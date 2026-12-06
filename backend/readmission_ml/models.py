"""Model definitions and hyper-parameter search spaces.

Required by the capstone brief: Logistic Regression, Random Forest, Gradient Boosting.
Extensions: XGBoost, CatBoost, an entity-embedding MLP and an FT-Transformer (deep learning),
plus a stacked ensemble built in train.py from the base models' out-of-fold predictions.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from scipy.stats import loguniform, randint, uniform
from sklearn.base import clone
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline

from .config import SEED
from .preprocess import build_catboost_pipeline, build_deep_pipeline, build_pipeline

CORE_MODELS = ("logreg", "random_forest", "grad_boost")
EXTENDED_MODELS = ("xgboost", "catboost", "mlp", "ft_transformer")
ALL_MODELS = CORE_MODELS + EXTENDED_MODELS


@dataclass
class ModelSpec:
    name: str
    display: str
    algorithm: str
    family: str  # "classical" | "boosting" | "deep"
    estimator: Any
    params: Any
    n_iter: int
    explainer: str  # "linear" | "tree" | "catboost" | "permutation"
    builder: Callable[[Any], Pipeline]
    search_jobs: int = -1  # parallel CV fits during search (1 for models that multithread themselves)
    notes: list[str] = field(default_factory=list)

    def pipeline(self) -> Pipeline:
        return self.builder(clone(self.estimator))


def get_specs() -> dict[str, ModelSpec]:
    from xgboost import XGBClassifier

    from .boosting import CatBoostModel
    from .deep import TorchTabularClassifier
    from .features import CATEGORICAL, CODES

    return {
        "logreg": ModelSpec(
            name="logreg", display="Logistic Regression", family="classical",
            algorithm="LogisticRegression (regularised, class-weighted)",
            estimator=LogisticRegression(max_iter=4000, tol=1e-4, class_weight="balanced"),
            params=[
                # L2 via lbfgs and L1 via liblinear: both converge quickly on ~80k rows.
                {"clf__solver": ["lbfgs"], "clf__l1_ratio": [0.0], "clf__C": loguniform(1e-3, 1e1)},
                {"clf__solver": ["liblinear"], "clf__l1_ratio": [1.0], "clf__C": loguniform(1e-3, 1e1)},
            ],
            n_iter=14, explainer="linear", builder=lambda e: build_pipeline(e, scale_numeric=True),
            notes=["Numeric features standardised; categoricals one-hot; ICD-9 codes target-encoded."],
        ),
        "random_forest": ModelSpec(
            name="random_forest", display="Random Forest", family="classical",
            algorithm="RandomForestClassifier (balanced_subsample)",
            estimator=RandomForestClassifier(n_estimators=300, class_weight="balanced_subsample", n_jobs=1,
                                             random_state=SEED),
            params={"clf__max_depth": [8, 12, 16, 20], "clf__min_samples_leaf": randint(10, 80),
                    "clf__max_features": ["sqrt", 0.2, 0.35]},
            n_iter=14, explainer="tree", builder=lambda e: build_pipeline(e, scale_numeric=False),
        ),
        "grad_boost": ModelSpec(
            name="grad_boost", display="Gradient Boosting", family="boosting",
            algorithm="HistGradientBoostingClassifier (class-weighted, early stopping)",
            estimator=HistGradientBoostingClassifier(class_weight="balanced", early_stopping=True,
                                                     validation_fraction=0.1, n_iter_no_change=25,
                                                     random_state=SEED),
            params={"clf__learning_rate": loguniform(0.02, 0.2), "clf__max_iter": randint(200, 900),
                    "clf__max_leaf_nodes": randint(15, 64), "clf__min_samples_leaf": randint(20, 250),
                    "clf__l2_regularization": loguniform(1e-3, 10), "clf__max_features": [1.0, 0.7, 0.5]},
            n_iter=24, explainer="tree", builder=lambda e: build_pipeline(e, scale_numeric=False),
        ),
        "xgboost": ModelSpec(
            name="xgboost", display="XGBoost", family="boosting",
            algorithm="XGBClassifier (hist, scale_pos_weight)",
            estimator=XGBClassifier(tree_method="hist", n_estimators=600, scale_pos_weight=7.8,
                                    eval_metric="aucpr", n_jobs=1, random_state=SEED, verbosity=0),
            params={"clf__learning_rate": loguniform(0.01, 0.15), "clf__n_estimators": randint(200, 900),
                    "clf__max_depth": randint(3, 8), "clf__min_child_weight": loguniform(1, 50),
                    "clf__subsample": uniform(0.6, 0.4), "clf__colsample_bytree": uniform(0.4, 0.6),
                    "clf__reg_lambda": loguniform(0.1, 50), "clf__gamma": loguniform(1e-3, 5)},
            n_iter=24, explainer="tree", builder=lambda e: build_pipeline(e, scale_numeric=False),
        ),
        "catboost": ModelSpec(
            name="catboost", display="CatBoost", family="boosting",
            algorithm="CatBoostClassifier (ordered target statistics on native categoricals)",
            estimator=CatBoostModel(iterations=800, learning_rate=0.05, depth=6, l2_leaf_reg=5,
                                    cat_features=tuple(CATEGORICAL + CODES), random_seed=SEED, thread_count=-1),
            params={"clf__depth": [4, 5, 6, 7], "clf__learning_rate": loguniform(0.02, 0.1),
                    "clf__l2_leaf_reg": loguniform(1, 20), "clf__iterations": randint(500, 1100),
                    "clf__random_strength": loguniform(0.3, 3)},
            n_iter=6, explainer="catboost", builder=build_catboost_pipeline, search_jobs=1,
            notes=["Categoricals and 3-digit ICD-9 codes handled natively (no one-hot)."],
        ),
        "mlp": ModelSpec(
            name="mlp", display="Neural Net (MLP)", family="deep",
            algorithm="Entity-embedding residual MLP (PyTorch, served with ONNX Runtime)",
            estimator=TorchTabularClassifier(arch="mlp", max_epochs=30, patience=5, n_threads=8),
            params={"clf__hidden": [128, 256, 384], "clf__n_blocks": [1, 2, 3], "clf__dropout": [0.1, 0.2, 0.3],
                    "clf__lr": loguniform(5e-4, 4e-3), "clf__weight_decay": loguniform(1e-5, 1e-3),
                    "clf__batch_size": [256, 512, 1024]},
            n_iter=8, explainer="permutation", builder=build_deep_pipeline, search_jobs=1,
            notes=["Learned embeddings for every categorical and ICD-9 code; early stopping on validation AUC."],
        ),
        "ft_transformer": ModelSpec(
            name="ft_transformer", display="FT-Transformer", family="deep",
            algorithm="Feature-Tokenizer Transformer (PyTorch, served with ONNX Runtime)",
            estimator=TorchTabularClassifier(arch="ft", d_model=48, n_blocks=2, n_heads=4, dropout=0.15, lr=1e-3,
                                             batch_size=1024, max_epochs=20, patience=4, n_threads=10),
            params={"clf__d_model": [48]},  # fixed architecture: each fit takes minutes on CPU
            n_iter=1, explainer="permutation", builder=build_deep_pipeline, search_jobs=1,
            notes=["Gorishniy et al. (2021): every feature becomes a token; attention across features."],
        ),
    }
