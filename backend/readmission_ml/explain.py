"""SHAP-based global and local explanations, aggregated back to original features.

One-hot columns (e.g. cat__medical_specialty_Cardiology) are summed into their source
feature (medical_specialty) so explanations read in clinical terms rather than dummies.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shap

from .features import CATEGORICAL, CODES, FEATURE_LABELS, FEATURES, NUMERIC, engineer


def transformed_feature_map(prep) -> list[str]:
    """For every transformed column, the original feature it came from."""
    names = prep.get_feature_names_out()
    cats_sorted = sorted(CATEGORICAL, key=len, reverse=True)
    out: list[str] = []
    for n in names:
        if n.startswith("num__"):
            out.append(n[len("num__"):])
            continue
        if n.startswith("te__"):
            out.append(n[len("te__"):])
            continue
        body = n[len("cat__"):] if n.startswith("cat__") else n
        for c in cats_sorted:
            if body.startswith(c + "_"):
                out.append(c)
                break
        else:
            out.append(body)
    return out


ID_FEATURES = {"admission_type_id", "discharge_disposition_id", "admission_source_id"}


def short_id_label(text: str) -> str:
    """'Discharged/transferred to SNF' -> 'SNF'; keeps labels short enough for plots."""
    t = text.strip()
    for prefix in ("Discharged/transferred/referred to ", "Discharged/transferred/referred ",
                   "Discharged/transferred to ", "Discharged/transferred within ", "Discharged to ",
                   "Transfer from ", "Transfer From "):
        if t.startswith(prefix):
            t = t[len(prefix):]
            break
    t = t.rstrip(" .")
    if not t:
        return text
    t = t[:1].upper() + t[1:]
    if len(t) > 36:
        t = t[:36].rsplit(" ", 1)[0] + "…"
    return t


def display_names(prep, lookups: dict[str, dict[str, str]] | None = None) -> list[str]:
    """Readable labels for transformed columns, e.g. 'Discharge destination = Home (1)'."""
    names = prep.get_feature_names_out()
    fmap = transformed_feature_map(prep)
    out = []
    for n, f in zip(names, fmap, strict=True):
        label = FEATURE_LABELS.get(f, f)
        if n.startswith("cat__"):
            level = n[len("cat__") + len(f) + 1:]
            desc = (lookups or {}).get(f, {}).get(level) if f in ID_FEATURES else None
            out.append(f"{label} = {short_id_label(desc)} ({level})" if desc else f"{label} = {level}")
        else:
            out.append(label)
    return out


class ShapExplainer:
    """Wraps a fitted pipeline [features -> prep -> clf] with a SHAP explainer."""

    supports_beeswarm = True

    def __init__(self, pipeline, kind: str, background_raw: pd.DataFrame | None = None,
                 lookups: dict[str, dict[str, str]] | None = None) -> None:
        self.pipeline = pipeline
        self.kind = kind
        self.pre = pipeline[:-1]
        self.clf = pipeline[-1]
        prep = pipeline.named_steps["prep"]
        self.fmap = transformed_feature_map(prep)
        self.display = display_names(prep, lookups)
        self.features = list(dict.fromkeys(self.fmap))
        self.M = np.zeros((len(self.fmap), len(self.features)))
        for i, f in enumerate(self.fmap):
            self.M[i, self.features.index(f)] = 1.0
        if kind == "linear":
            if background_raw is None:
                raise ValueError("Linear explainer needs background data")
            bg = self.transform(background_raw)
            masker = shap.maskers.Independent(bg, max_samples=len(bg))
            self.explainer = shap.LinearExplainer(self.clf, masker)
            self.units = "log-odds"
        else:
            self.explainer = shap.TreeExplainer(self.clf)
            # sklearn RF trees store class probabilities; boosted trees work in log-odds.
            self.units = "probability" if hasattr(self.clf, "estimators_") else "log-odds"

    def transform(self, X_raw: pd.DataFrame) -> np.ndarray:
        return np.asarray(self.pre.transform(X_raw), dtype=float)

    def shap_matrix(self, Z: np.ndarray, approximate: bool = False) -> np.ndarray:
        """approximate=True uses Saabas path attribution (much faster for deep forests)."""
        if self.kind == "tree":
            approximate = approximate and hasattr(self.clf, "estimators_")  # only deep forests need it
            sv = self.explainer.shap_values(Z, check_additivity=False, approximate=approximate)
        else:
            sv = self.explainer.shap_values(Z)
        if isinstance(sv, list):
            sv = sv[1]
        sv = np.asarray(sv, dtype=float)
        if sv.ndim == 3:
            sv = sv[..., 1]
        return sv

    def aggregated(self, X_raw: pd.DataFrame, approximate: bool = False) -> tuple[np.ndarray, np.ndarray]:
        """Returns (aggregated shap [n, n_features], transformed matrix Z)."""
        Z = self.transform(X_raw)
        return self.shap_matrix(Z, approximate=approximate) @ self.M, Z

    def local(self, X_raw: pd.DataFrame, top_k: int = 6) -> list[tuple[str, float]]:
        agg, _ = self.aggregated(X_raw)
        row = agg[0]
        order = np.argsort(-np.abs(row))[:top_k]
        return [(self.features[i], float(row[i])) for i in order]

    def global_importance(self, X_raw: pd.DataFrame) -> list[dict]:
        agg, _ = self.aggregated(X_raw)
        mean_abs = np.abs(agg).mean(axis=0)
        mean_signed = agg.mean(axis=0)
        order = np.argsort(-mean_abs)
        return [
            {
                "feature": self.features[i],
                "label": FEATURE_LABELS.get(self.features[i], self.features[i]),
                "mean_abs_shap": round(float(mean_abs[i]), 6),
                "mean_shap": round(float(mean_signed[i]), 6),
            }
            for i in order
        ]


def logreg_odds_ratios(pipeline, top: int = 25, lookups: dict[str, dict[str, str]] | None = None) -> list[dict]:
    """exp(coef) for the logistic regression, per transformed column.

    Numeric features are standardised, so their odds ratio is per 1 standard deviation.
    Categorical levels are one-hot without a dropped reference (regularised), so their odds
    ratio is relative to the average level of that feature.
    """
    prep = pipeline.named_steps["prep"]
    coefs = pipeline[-1].coef_[0]
    names = display_names(prep, lookups)
    fmap = transformed_feature_map(prep)
    order = np.argsort(-np.abs(coefs))[:top]
    return [
        {
            "term": names[i],
            "feature": fmap[i],
            "coef": round(float(coefs[i]), 5),
            "odds_ratio": round(float(np.exp(coefs[i])), 5),
            "kind": "per 1 SD" if fmap[i] not in CATEGORICAL else "category level",
        }
        for i in order
    ]


def _global_from_agg(features: list[str], agg: np.ndarray) -> list[dict]:
    mean_abs = np.abs(agg).mean(axis=0)
    mean_signed = agg.mean(axis=0)
    order = np.argsort(-mean_abs)
    return [{"feature": features[i], "label": FEATURE_LABELS.get(features[i], features[i]),
             "mean_abs_shap": round(float(mean_abs[i]), 6), "mean_shap": round(float(mean_signed[i]), 6)}
            for i in order]


class CatBoostExplainer:
    """Exact TreeSHAP computed by CatBoost itself on native categorical features (log-odds)."""

    kind = "catboost"
    units = "log-odds"
    supports_beeswarm = False

    def __init__(self, pipeline) -> None:
        self.pipeline = pipeline
        self.clf = pipeline[-1]
        self.features = list(FEATURES)

    def aggregated(self, X_raw: pd.DataFrame, approximate: bool = False) -> tuple[np.ndarray, None]:
        from catboost import Pool

        Z = self.pipeline[:-1].transform(X_raw)
        sv = self.clf.get_feature_importance(Pool(Z, cat_features=CATEGORICAL + CODES), type="ShapValues")
        return np.asarray(sv)[:, :-1], None

    def local(self, X_raw: pd.DataFrame, top_k: int = 6) -> list[tuple[str, float]]:
        row = self.aggregated(X_raw)[0][0]
        order = np.argsort(-np.abs(row))[:top_k]
        return [(self.features[i], float(row[i])) for i in order]

    def global_importance(self, X_raw: pd.DataFrame) -> list[dict]:
        return _global_from_agg(self.features, self.aggregated(X_raw)[0])


class PermutationExplainer:
    """Model-agnostic Shapley values by permutation sampling (Strumbelj & Kononenko, 2014).

    Works for any model exposing ``predict_proba_features(engineered_frame)`` (neural networks,
    the stacked ensemble). Features are switched one at a time from background values to the
    patient's values along random permutations (antithetic pairs); each feature's average marginal
    change in the *calibrated* probability is its contribution. Per permutation the contributions
    sum exactly to p(patient) - mean p(background), so explanations are additive like TreeSHAP.
    All permutations for a row are scored in one batched call.
    """

    kind = "permutation"
    units = "probability"
    supports_beeswarm = False

    def __init__(self, model, background_raw: pd.DataFrame, n_background: int = 24, n_perm: int = 6,
                 seed: int = 42) -> None:
        self.model = model
        self.features = list(FEATURES)
        self.n_perm = max(2, n_perm - n_perm % 2)
        self.seed = seed
        bg = engineer(background_raw)
        self.bg = bg.sample(n=min(n_background, len(bg)), random_state=seed).reset_index(drop=True)
        self._num_idx = [self.features.index(c) for c in NUMERIC]

    def _frame(self, arr: np.ndarray) -> pd.DataFrame:
        df = pd.DataFrame(arr, columns=self.features)
        df[NUMERIC] = df[NUMERIC].astype(float)
        return df

    def _row(self, x: np.ndarray, n_perm: int, n_bg: int, rng: np.random.Generator) -> np.ndarray:
        F = len(self.features)
        base = self.bg.iloc[:n_bg].to_numpy(dtype=object)
        perms = []
        for _ in range(n_perm // 2):
            perm = rng.permutation(F)
            perms += [perm, perm[::-1]]
        blocks = []
        for perm in perms:
            for k in range(F + 1):
                block = base.copy()
                if k:
                    cols = perm[:k]
                    block[:, cols] = x[cols]
                blocks.append(block)
        preds = self.model.predict_proba_features(self._frame(np.vstack(blocks)))
        v = preds.reshape(len(perms), F + 1, n_bg).mean(axis=2)
        phi = np.zeros(F)
        for pi, perm in enumerate(perms):
            phi[perm] += np.diff(v[pi])
        return phi / len(perms)

    def aggregated(self, X_raw: pd.DataFrame, approximate: bool = False) -> tuple[np.ndarray, None]:
        E = engineer(X_raw)
        rng = np.random.default_rng(self.seed)
        n_perm, n_bg = (2, 8) if approximate else (self.n_perm, len(self.bg))
        X = E.to_numpy(dtype=object)
        return np.vstack([self._row(X[i], n_perm, n_bg, rng) for i in range(len(E))]), None

    def local(self, X_raw: pd.DataFrame, top_k: int = 6) -> list[tuple[str, float]]:
        row = self.aggregated(X_raw)[0][0]
        order = np.argsort(-np.abs(row))[:top_k]
        return [(self.features[i], float(row[i])) for i in order]

    def global_importance(self, X_raw: pd.DataFrame) -> list[dict]:
        return _global_from_agg(self.features, self.aggregated(X_raw)[0])


def make_explainer(model, kind: str, background_raw: pd.DataFrame | None = None,
                   lookups: dict[str, dict[str, str]] | None = None):
    """Factory used by training and by the API's model manager."""
    if kind in ("linear", "tree"):
        return ShapExplainer(model.pipeline, kind, background_raw=background_raw, lookups=lookups)
    if kind == "catboost":
        return CatBoostExplainer(model.pipeline)
    if kind == "permutation":
        if background_raw is None:
            raise ValueError("Permutation explainer needs background data")
        return PermutationExplainer(model, background_raw)
    raise ValueError(f"Unknown explainer kind: {kind}")
