"""Metrics, bootstrap confidence intervals, curves and threshold selection."""

from __future__ import annotations

import numpy as np
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    log_loss,
    precision_recall_curve,
    roc_auc_score,
    roc_curve,
)


def confusion_at(y: np.ndarray, p: np.ndarray, t: float) -> tuple[int, int, int, int]:
    pred = p >= t
    tp = int(np.sum(pred & (y == 1)))
    fp = int(np.sum(pred & (y == 0)))
    fn = int(np.sum(~pred & (y == 1)))
    tn = int(np.sum(~pred & (y == 0)))
    return tp, fp, tn, fn


def _safe_div(a: float, b: float) -> float:
    return float(a / b) if b else 0.0


def threshold_metrics(y: np.ndarray, p: np.ndarray, t: float) -> dict:
    tp, fp, tn, fn = confusion_at(y, p, t)
    recall = _safe_div(tp, tp + fn)
    precision = _safe_div(tp, tp + fp)
    return {
        "threshold": float(t),
        "tp": tp, "fp": fp, "tn": tn, "fn": fn,
        "recall": recall,
        "specificity": _safe_div(tn, tn + fp),
        "precision": precision,
        "npv": _safe_div(tn, tn + fn),
        "f1": _safe_div(2 * precision * recall, precision + recall),
        "accuracy": _safe_div(tp + tn, len(y)),
        "flagged_rate": _safe_div(tp + fp, len(y)),
    }


def lift_at(y: np.ndarray, p: np.ndarray, frac: float = 0.10) -> float:
    n = max(1, int(round(len(p) * frac)))
    top = np.argsort(-p)[:n]
    base = y.mean()
    return float(y[top].mean() / base) if base > 0 else 0.0


def binary_metrics(y: np.ndarray, p: np.ndarray, t: float) -> dict:
    y = np.asarray(y).astype(int)
    p = np.asarray(p, dtype=float)
    out = {
        "n": int(len(y)),
        "positives": int(y.sum()),
        "base_rate": float(y.mean()),
        "roc_auc": float(roc_auc_score(y, p)),
        "pr_auc": float(average_precision_score(y, p)),
        "brier": float(brier_score_loss(y, p)),
        "log_loss": float(log_loss(y, np.clip(p, 1e-6, 1 - 1e-6))),
        "lift_top_decile": lift_at(y, p, 0.10),
    }
    out.update(threshold_metrics(y, p, t))
    return out


CI_METRICS = ("roc_auc", "pr_auc", "brier", "recall", "precision", "f1", "specificity")


def bootstrap_ci(y: np.ndarray, p: np.ndarray, t: float, n_boot: int = 1000, seed: int = 42) -> dict:
    """Percentile 95% CIs from encounter-level bootstrap resamples of the test set."""
    rng = np.random.default_rng(seed)
    y = np.asarray(y).astype(int)
    p = np.asarray(p, dtype=float)
    n = len(y)
    samples: dict[str, list[float]] = {k: [] for k in CI_METRICS}
    for _ in range(n_boot):
        idx = rng.integers(0, n, n)
        yb, pb = y[idx], p[idx]
        if yb.min() == yb.max():
            continue
        samples["roc_auc"].append(roc_auc_score(yb, pb))
        samples["pr_auc"].append(average_precision_score(yb, pb))
        samples["brier"].append(brier_score_loss(yb, pb))
        m = threshold_metrics(yb, pb, t)
        for k in ("recall", "precision", "f1", "specificity"):
            samples[k].append(m[k])
    return {k: [float(np.percentile(v, 2.5)), float(np.percentile(v, 97.5))] for k, v in samples.items()}


def paired_auc_test(y: np.ndarray, p_a: np.ndarray, p_b: np.ndarray, n_boot: int = 1000, seed: int = 7) -> dict:
    """Paired bootstrap for AUC(a) - AUC(b) on the same test rows."""
    rng = np.random.default_rng(seed)
    y = np.asarray(y).astype(int)
    n = len(y)
    diffs = []
    for _ in range(n_boot):
        idx = rng.integers(0, n, n)
        yb = y[idx]
        if yb.min() == yb.max():
            continue
        diffs.append(roc_auc_score(yb, p_a[idx]) - roc_auc_score(yb, p_b[idx]))
    diffs = np.asarray(diffs)
    observed = roc_auc_score(y, p_a) - roc_auc_score(y, p_b)
    p_two_sided = float(min(1.0, 2 * min((diffs <= 0).mean(), (diffs >= 0).mean())))
    return {
        "auc_diff": float(observed),
        "ci95": [float(np.percentile(diffs, 2.5)), float(np.percentile(diffs, 97.5))],
        "p_value": p_two_sided,
        "significant_at_0_05": bool(p_two_sided < 0.05),
    }


def _downsample(arrs: list[np.ndarray], max_points: int = 200) -> list[np.ndarray]:
    n = len(arrs[0])
    if n <= max_points:
        return arrs
    idx = np.unique(np.linspace(0, n - 1, max_points).round().astype(int))
    return [a[idx] for a in arrs]


def roc_points(y, p) -> list[dict]:
    fpr, tpr, thr = roc_curve(y, p)
    thr = np.where(np.isinf(thr), 1.0, thr)
    fpr, tpr, thr = _downsample([fpr, tpr, thr])
    return [{"fpr": round(float(a), 5), "tpr": round(float(b), 5), "threshold": round(float(c), 5)}
            for a, b, c in zip(fpr, tpr, thr, strict=True)]


def pr_points(y, p) -> list[dict]:
    prec, rec, thr = precision_recall_curve(y, p)
    thr = np.append(thr, 1.0)
    rec, prec, thr = _downsample([rec, prec, thr])
    return [{"recall": round(float(a), 5), "precision": round(float(b), 5), "threshold": round(float(c), 5)}
            for a, b, c in zip(rec, prec, thr, strict=True)]


def calibration_points(y, p, n_bins: int = 10) -> list[dict]:
    """Reliability diagram points using equal-count (quantile) bins."""
    y = np.asarray(y).astype(int)
    p = np.asarray(p, dtype=float)
    edges = np.unique(np.quantile(p, np.linspace(0, 1, n_bins + 1)))
    bins = np.clip(np.digitize(p, edges[1:-1], right=True), 0, len(edges) - 2)
    out = []
    for b in range(len(edges) - 1):
        mask = bins == b
        if not mask.any():
            continue
        out.append({
            "mean_predicted": round(float(p[mask].mean()), 5),
            "observed_rate": round(float(y[mask].mean()), 5),
            "count": int(mask.sum()),
        })
    return out


def threshold_table(y, p) -> list[dict]:
    y = np.asarray(y).astype(int)
    p = np.asarray(p, dtype=float)
    rows = []
    for t in np.round(np.arange(0.01, 1.0, 0.01), 2):
        m = threshold_metrics(y, p, float(t))
        rows.append({k: (round(v, 5) if isinstance(v, float) else v) for k, v in m.items()})
    return rows


def choose_threshold(y: np.ndarray, p: np.ndarray, strategy: str = "youden") -> tuple[float, str]:
    """Pick the operating threshold on OUT-OF-FOLD predictions (never on the test set).

    strategies: "youden" (max sensitivity + specificity - 1), "f1", "recall:<x>", "topk:<frac>".
    """
    y = np.asarray(y).astype(int)
    p = np.asarray(p, dtype=float)
    grid = np.round(np.arange(0.01, 0.99, 0.005), 3)
    if strategy == "youden":
        best = max(grid, key=lambda t: (lambda m: m["recall"] + m["specificity"] - 1)(threshold_metrics(y, p, t)))
        return float(best), "Youden's J (maximises sensitivity + specificity) on out-of-fold predictions"
    if strategy == "f1":
        best = max(grid, key=lambda t: threshold_metrics(y, p, t)["f1"])
        return float(best), "Maximum F1 on out-of-fold predictions"
    if strategy.startswith("recall:"):
        target = float(strategy.split(":")[1])
        ok = [t for t in grid if threshold_metrics(y, p, t)["recall"] >= target]
        return float(max(ok) if ok else grid[0]), f"Highest threshold with out-of-fold recall >= {target:.2f}"
    if strategy.startswith("topk:"):
        frac = float(strategy.split(":")[1])
        return float(np.quantile(p, 1 - frac)), f"Flags the top {frac:.0%} highest-risk patients"
    raise ValueError(f"Unknown threshold strategy: {strategy}")
