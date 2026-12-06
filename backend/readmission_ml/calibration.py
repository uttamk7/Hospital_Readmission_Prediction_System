"""Leak-free probability calibration.

Class weighting inflates predicted probabilities. We fit a Platt (sigmoid) map on the
logit of *out-of-fold* training predictions, so the calibrator never sees a row the
underlying model was trained on. Platt scaling is strictly monotonic, so ROC-AUC and the
ranking of patients are unchanged; only the probability scale is corrected.
"""

from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression

EPS = 1e-6


def _logit(p: np.ndarray) -> np.ndarray:
    p = np.clip(np.asarray(p, dtype=float), EPS, 1 - EPS)
    return np.log(p / (1 - p)).reshape(-1, 1)


class PlattCalibrator:
    def __init__(self) -> None:
        self.lr = LogisticRegression(C=1e6, max_iter=1000)

    def fit(self, p_raw: np.ndarray, y: np.ndarray) -> PlattCalibrator:
        self.lr.fit(_logit(p_raw), np.asarray(y))
        return self

    def transform(self, p_raw: np.ndarray) -> np.ndarray:
        return self.lr.predict_proba(_logit(p_raw))[:, 1]

    @property
    def params(self) -> dict:
        return {"slope": float(self.lr.coef_[0, 0]), "intercept": float(self.lr.intercept_[0])}


class CalibratedModel:
    """A fitted sklearn pipeline plus its calibrator; what gets saved and served."""

    classes_ = np.array([0, 1])

    def __init__(self, pipeline, calibrator: PlattCalibrator) -> None:
        self.pipeline = pipeline
        self.calibrator = calibrator

    def predict_proba_raw(self, X) -> np.ndarray:
        return self.pipeline.predict_proba(X)[:, 1]

    def predict_proba(self, X) -> np.ndarray:
        p = self.calibrator.transform(self.predict_proba_raw(X))
        return np.column_stack([1 - p, p])

    def predict(self, X, threshold: float = 0.5) -> np.ndarray:
        return (self.predict_proba(X)[:, 1] >= threshold).astype(int)

    def predict_proba_features(self, E) -> np.ndarray:
        """Calibrated probability from an already-engineered feature frame (skips engineer())."""
        return self.calibrator.transform(self.pipeline[1:].predict_proba(E)[:, 1])


class StackedModel:
    """Stacked ensemble: logistic meta-learner over the logits of calibrated base-model probabilities.

    The meta-learner is fitted on out-of-fold predictions of the base models (patient-grouped
    folds), so it never sees a prediction made on a row the base model was trained on.
    Its output is already calibrated (it is a logistic model fitted to the outcome).
    """

    classes_ = np.array([0, 1])
    pipeline = None

    def __init__(self, bases: dict[str, CalibratedModel], meta: LogisticRegression) -> None:
        self.bases = bases
        self.meta = meta

    @property
    def weights(self) -> dict[str, float]:
        return {n: float(w) for n, w in zip(self.bases, self.meta.coef_[0], strict=True)}

    def _stack(self, cols: list[np.ndarray]) -> np.ndarray:
        return np.column_stack([_logit(c).ravel() for c in cols])

    def predict_proba(self, X) -> np.ndarray:
        p = self.meta.predict_proba(self._stack([m.predict_proba(X)[:, 1] for m in self.bases.values()]))[:, 1]
        return np.column_stack([1 - p, p])

    def predict_proba_raw(self, X) -> np.ndarray:
        return self.predict_proba(X)[:, 1]

    def predict_proba_features(self, E) -> np.ndarray:
        cols = [m.predict_proba_features(E) for m in self.bases.values()]
        return self.meta.predict_proba(self._stack(cols))[:, 1]
