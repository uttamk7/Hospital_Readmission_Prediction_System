"""Deep-learning tabular classifiers (PyTorch for training, ONNX Runtime for serving).

Two architectures:

* ``mlp`` - entity-embedding MLP (Guo & Berkhahn, 2016): each categorical feature gets a learned
  embedding, concatenated with standardised numeric features and fed through residual MLP blocks.
* ``ft``  - FT-Transformer (Gorishniy et al., 2021): every feature (numeric or categorical) is
  tokenised into a d-dimensional vector, a [CLS] token is prepended and a small Transformer
  encoder attends across features; the [CLS] output predicts readmission.

The estimator is sklearn-compatible. After ``fit`` the network is exported to ONNX and the
PyTorch weights are dropped, so the saved artefact needs only ``onnxruntime`` (no torch) to serve.

Input: a numeric matrix whose first ``n_num`` columns are numeric (already scaled) and whose
remaining columns are ordinal category codes (``-1`` = unknown/rare), as produced by
``preprocess.build_deep_preprocessor``.
"""

from __future__ import annotations

import io
import time

import numpy as np
from sklearn.base import BaseEstimator, ClassifierMixin


class TorchTabularClassifier(ClassifierMixin, BaseEstimator):
    def __init__(self, arch: str = "mlp", n_num: int = 0, d_model: int = 64, hidden: int = 256,
                 n_blocks: int = 2, n_heads: int = 8, dropout: float = 0.15, lr: float = 2e-3,
                 weight_decay: float = 1e-4, batch_size: int = 512, max_epochs: int = 40, patience: int = 5,
                 pos_weight: float | None = None, random_state: int = 42, n_threads: int = 8, verbose: bool = False,
                 isolate: bool = True):
        self.arch = arch
        self.n_num = n_num
        self.d_model = d_model
        self.hidden = hidden
        self.n_blocks = n_blocks
        self.n_heads = n_heads
        self.dropout = dropout
        self.lr = lr
        self.weight_decay = weight_decay
        self.batch_size = batch_size
        self.max_epochs = max_epochs
        self.patience = patience
        self.pos_weight = pos_weight
        self.random_state = random_state
        self.n_threads = n_threads
        self.verbose = verbose
        self.isolate = isolate

    # ------------------------------------------------------------------ network
    def _build(self, cardinalities: list[int]):
        import torch
        from torch import nn

        n_num, d, drop = self.n_num, self.d_model, self.dropout

        class MLP(nn.Module):
            def __init__(self):
                super().__init__()
                self.embs = nn.ModuleList([nn.Embedding(c, min(24, max(4, (c + 1) // 2))) for c in cardinalities])
                width = n_num + sum(e.embedding_dim for e in self.embs)
                h = int(outer.hidden)
                self.inp = nn.Sequential(nn.Linear(width, h), nn.SiLU(), nn.Dropout(drop))
                self.blocks = nn.ModuleList([
                    nn.Sequential(nn.LayerNorm(h), nn.Linear(h, h), nn.SiLU(), nn.Dropout(drop), nn.Linear(h, h))
                    for _ in range(outer.n_blocks)
                ])
                self.head = nn.Sequential(nn.LayerNorm(h), nn.Linear(h, 1))

            def forward(self, x_num, x_cat):
                parts = [x_num] + [emb(x_cat[:, i]) for i, emb in enumerate(self.embs)]
                z = self.inp(torch.cat(parts, dim=1))
                for blk in self.blocks:
                    z = z + blk(z)
                return self.head(z).squeeze(1)

        class FTTransformer(nn.Module):
            def __init__(self):
                super().__init__()
                self.num_w = nn.Parameter(torch.randn(n_num, d) * 0.1)
                self.num_b = nn.Parameter(torch.zeros(n_num, d))
                self.embs = nn.ModuleList([nn.Embedding(c, d) for c in cardinalities])
                self.cls = nn.Parameter(torch.zeros(1, 1, d))
                layer = nn.TransformerEncoderLayer(d, outer.n_heads, dim_feedforward=d * 2, dropout=drop,
                                                   batch_first=True, norm_first=True, activation="gelu")
                self.encoder = nn.TransformerEncoder(layer, num_layers=outer.n_blocks, enable_nested_tensor=False)
                self.head = nn.Sequential(nn.LayerNorm(d), nn.ReLU(), nn.Linear(d, 1))

            def forward(self, x_num, x_cat):
                tok_num = x_num.unsqueeze(2) * self.num_w.unsqueeze(0) + self.num_b.unsqueeze(0)
                tok_cat = torch.stack([emb(x_cat[:, i]) for i, emb in enumerate(self.embs)], dim=1)
                cls = self.cls.expand(x_num.shape[0], -1, -1)
                z = self.encoder(torch.cat([cls, tok_num, tok_cat], dim=1))
                return self.head(z[:, 0]).squeeze(1)

        outer = self
        return MLP() if self.arch == "mlp" else FTTransformer()

    # ------------------------------------------------------------------ data
    def _split(self, X: np.ndarray):
        X = np.asarray(X, dtype=np.float32)
        x_num = X[:, : self.n_num].astype(np.float32)
        x_cat = X[:, self.n_num:].astype(np.int64) + 1  # -1 (unknown) -> 0
        if hasattr(self, "cardinalities_"):
            x_cat = np.minimum(x_cat, np.asarray(self.cardinalities_) - 1)
        return x_num, np.maximum(x_cat, 0)

    # ------------------------------------------------------------------ fit
    _FITTED = ("onnx_bytes_", "cardinalities_", "history_", "best_val_auc_", "epochs_trained_", "classes_")

    def fit(self, X, y):
        """Train in a fresh spawned process when ``isolate`` is set.

        PyTorch and XGBoost/LightGBM ship different OpenMP runtimes; once one is initialised in a
        process the other can deadlock. Isolating each fit makes training safe regardless of what
        the parent process has already loaded, and the child returns only the ONNX graph.
        """
        if self.isolate:
            import multiprocessing as mp
            from concurrent.futures import ProcessPoolExecutor

            params = {**self.get_params(), "isolate": False}
            with ProcessPoolExecutor(max_workers=1, mp_context=mp.get_context("spawn")) as ex:
                state = ex.submit(_fit_in_child, params, np.asarray(X, dtype=np.float32), np.asarray(y)).result()
            for k, v in state.items():
                setattr(self, k, v)
            self._session = None
            return self
        return self._fit_local(X, y)

    def _fit_local(self, X, y):
        import torch

        torch.manual_seed(self.random_state)
        torch.set_num_threads(self.n_threads)
        rng = np.random.default_rng(self.random_state)
        X = np.asarray(X, dtype=np.float32)
        y = np.asarray(y).astype(np.float32)
        self.classes_ = np.array([0, 1])
        cat_raw = X[:, self.n_num:].astype(np.int64) + 1
        self.cardinalities_ = [int(cat_raw[:, j].max()) + 2 for j in range(cat_raw.shape[1])]
        x_num, x_cat = self._split(X)

        # 10% internal validation split for early stopping.
        idx = rng.permutation(len(y))
        n_val = max(1, int(0.1 * len(y)))
        va, tr = idx[:n_val], idx[n_val:]
        net = self._build(self.cardinalities_)
        pw = self.pos_weight if self.pos_weight is not None else float((1 - y.mean()) / max(y.mean(), 1e-6))
        loss_fn = torch.nn.BCEWithLogitsLoss(pos_weight=torch.tensor(pw))
        opt = torch.optim.AdamW(net.parameters(), lr=self.lr, weight_decay=self.weight_decay)
        steps_per_epoch = int(np.ceil(len(tr) / self.batch_size))
        sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=self.lr, total_steps=steps_per_epoch * self.max_epochs,
                                                    pct_start=0.15)
        tn, tc, ty = torch.from_numpy(x_num[tr]), torch.from_numpy(x_cat[tr]), torch.from_numpy(y[tr])
        vn, vc, vy = torch.from_numpy(x_num[va]), torch.from_numpy(x_cat[va]), y[va]

        from sklearn.metrics import roc_auc_score

        best, best_state, bad = -1.0, None, 0
        self.history_ = []
        t0 = time.time()
        for epoch in range(self.max_epochs):
            net.train()
            perm = torch.from_numpy(rng.permutation(len(tr)))
            for i in range(steps_per_epoch):
                b = perm[i * self.batch_size:(i + 1) * self.batch_size]
                opt.zero_grad()
                loss = loss_fn(net(tn[b], tc[b]), ty[b])
                loss.backward()
                torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
                opt.step()
                sched.step()
            net.eval()
            with torch.no_grad():
                pv = torch.sigmoid(net(vn, vc)).numpy()
            auc = float(roc_auc_score(vy, pv)) if 0 < vy.sum() < len(vy) else 0.5
            self.history_.append({"epoch": epoch + 1, "val_auc": round(auc, 5)})
            if self.verbose:
                print(f"  epoch {epoch + 1:2d} val AUC {auc:.4f} ({time.time() - t0:.0f}s)", flush=True)
            if auc > best + 1e-4:
                best, bad = auc, 0
                best_state = {k: v.detach().clone() for k, v in net.state_dict().items()}
            else:
                bad += 1
                if bad >= self.patience:
                    break
        net.load_state_dict(best_state)
        net.eval()
        self.best_val_auc_ = best
        self.epochs_trained_ = len(self.history_)
        self._export_onnx(net)
        return self

    def _export_onnx(self, net) -> None:
        import torch

        buf = io.BytesIO()
        dummy = (torch.zeros(2, self.n_num), torch.zeros(2, len(self.cardinalities_), dtype=torch.long))
        torch.onnx.export(net, dummy, buf, input_names=["x_num", "x_cat"], output_names=["logit"],
                          dynamic_axes={"x_num": {0: "n"}, "x_cat": {0: "n"}, "logit": {0: "n"}},
                          opset_version=17, dynamo=False)
        self.onnx_bytes_ = buf.getvalue()
        self._session = None

    # ------------------------------------------------------------------ serve
    def _sess(self):
        if getattr(self, "_session", None) is None:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 1
            opts.inter_op_num_threads = 1
            self._session = ort.InferenceSession(self.onnx_bytes_, opts, providers=["CPUExecutionProvider"])
        return self._session

    def decision_function(self, X) -> np.ndarray:
        x_num, x_cat = self._split(X)
        out = []
        sess = self._sess()
        for i in range(0, len(x_num), 8192):
            out.append(sess.run(["logit"], {"x_num": x_num[i:i + 8192], "x_cat": x_cat[i:i + 8192]})[0])
        return np.concatenate(out) if out else np.zeros(0, dtype=np.float32)

    def predict_proba(self, X) -> np.ndarray:
        z = np.clip(self.decision_function(X).astype(np.float64), -30, 30)
        p = 1.0 / (1.0 + np.exp(-z))
        return np.column_stack([1 - p, p])

    def predict(self, X) -> np.ndarray:
        return (self.predict_proba(X)[:, 1] >= 0.5).astype(int)

    def __getstate__(self):
        state = self.__dict__.copy()
        state["_session"] = None  # ONNX sessions are not picklable; rebuilt lazily
        return state


def _fit_in_child(params: dict, X: np.ndarray, y: np.ndarray) -> dict:
    model = TorchTabularClassifier(**params)._fit_local(X, y)
    return {k: getattr(model, k) for k in TorchTabularClassifier._FITTED}
