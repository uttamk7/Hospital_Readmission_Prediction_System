"""sklearn-compatible CatBoost wrapper.

CatBoostClassifier stores ``cat_features`` in a way that fails scikit-learn >= 1.8's strict
``clone()`` check, which RandomizedSearchCV and cross_val_predict rely on. This wrapper exposes plain
hyper-parameters and builds the CatBoost model inside ``fit``.
"""

from __future__ import annotations

import numpy as np
from sklearn.base import BaseEstimator, ClassifierMixin


class CatBoostModel(ClassifierMixin, BaseEstimator):
    def __init__(self, iterations: int = 800, learning_rate: float = 0.05, depth: int = 6, l2_leaf_reg: float = 5.0,
                 random_strength: float = 1.0, auto_class_weights: str | None = "Balanced",
                 cat_features: tuple[str, ...] = (), random_seed: int = 42, thread_count: int = -1):
        self.iterations = iterations
        self.learning_rate = learning_rate
        self.depth = depth
        self.l2_leaf_reg = l2_leaf_reg
        self.random_strength = random_strength
        self.auto_class_weights = auto_class_weights
        self.cat_features = cat_features
        self.random_seed = random_seed
        self.thread_count = thread_count

    def fit(self, X, y):
        from catboost import CatBoostClassifier

        self.model_ = CatBoostClassifier(
            iterations=self.iterations, learning_rate=self.learning_rate, depth=self.depth,
            l2_leaf_reg=self.l2_leaf_reg, random_strength=self.random_strength,
            auto_class_weights=self.auto_class_weights, cat_features=list(self.cat_features),
            random_seed=self.random_seed, thread_count=self.thread_count, verbose=0, allow_writing_files=False,
        )
        self.model_.fit(X, np.asarray(y))
        self.classes_ = np.array([0, 1])
        return self

    def predict_proba(self, X) -> np.ndarray:
        return self.model_.predict_proba(X)

    def predict(self, X) -> np.ndarray:
        return (self.predict_proba(X)[:, 1] >= 0.5).astype(int)

    def get_feature_importance(self, *args, **kwargs):
        return self.model_.get_feature_importance(*args, **kwargs)
