"""Preprocessing and full-pipeline builders, one per model family.

Every saved pipeline is  raw encounter rows -> engineer() -> family-specific preprocessing -> model,
so the API always sends the same raw fields regardless of which model is active.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import (
    FunctionTransformer,
    OneHotEncoder,
    OrdinalEncoder,
    StandardScaler,
    TargetEncoder,
)

from .config import SEED
from .features import CATEGORICAL, CODES, FEATURES, NUMERIC, engineer


def feature_step() -> FunctionTransformer:
    return FunctionTransformer(engineer, validate=False)


def build_preprocessor(scale_numeric: bool, min_frequency: int = 50) -> ColumnTransformer:
    """One-hot for low-cardinality categoricals, cross-fitted target encoding for ICD-9 codes.

    TargetEncoder.fit_transform uses internal cross-fitting, so training rows never see their
    own label in the encoding (no target leakage inside a pipeline).
    """
    num_steps: list = [("impute", SimpleImputer(strategy="median"))]
    if scale_numeric:
        num_steps.append(("scale", StandardScaler()))
    cat = OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=min_frequency, sparse_output=False)
    te_steps: list = [("te", TargetEncoder(target_type="binary", random_state=SEED))]
    if scale_numeric:
        te_steps.append(("scale", StandardScaler()))
    return ColumnTransformer(
        [("num", Pipeline(num_steps), NUMERIC), ("cat", cat, CATEGORICAL), ("te", Pipeline(te_steps), CODES)],
        verbose_feature_names_out=True,
    )


def build_pipeline(estimator, scale_numeric: bool) -> Pipeline:
    """LR / RF / HistGB / XGBoost."""
    return Pipeline([("features", feature_step()), ("prep", build_preprocessor(scale_numeric)), ("clf", estimator)])


# ---------------------------------------------------------------- CatBoost (native categoricals)
def _catboost_frame(df: pd.DataFrame) -> pd.DataFrame:
    out = df[FEATURES].copy()
    for c in CATEGORICAL + CODES:
        out[c] = out[c].astype(str)
    return out


def build_catboost_pipeline(estimator) -> Pipeline:
    return Pipeline([("features", feature_step()),
                     ("prep", FunctionTransformer(_catboost_frame, validate=False)),
                     ("clf", estimator)])


# ---------------------------------------------------------------- neural networks
def build_deep_preprocessor() -> ColumnTransformer:
    """log1p + standardise numerics; ordinal codes (-1 = unknown/rare) for embeddings."""
    num = Pipeline([("impute", SimpleImputer(strategy="median")),
                    ("log", FunctionTransformer(np.log1p, feature_names_out="one-to-one")),
                    ("scale", StandardScaler())])
    cat = OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1, encoded_missing_value=-1,
                         min_frequency=20)
    return ColumnTransformer([("num", num, NUMERIC), ("cat", cat, CATEGORICAL + CODES)],
                             verbose_feature_names_out=True)


def build_deep_pipeline(estimator) -> Pipeline:
    estimator.set_params(n_num=len(NUMERIC))
    return Pipeline([("features", feature_step()), ("prep", build_deep_preprocessor()), ("clf", estimator)])
