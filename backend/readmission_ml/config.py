"""Central paths and constants for the ML pipeline."""

from __future__ import annotations

import os
from pathlib import Path

PKG_DIR = Path(__file__).resolve().parent
BACKEND_DIR = PKG_DIR.parent

DATA_DIR = Path(os.getenv("READMIT_DATA_DIR", BACKEND_DIR / "data"))
RAW_DIR = DATA_DIR / "raw"
RAW_CSV = RAW_DIR / "diabetic_data.csv"
IDS_CSV = RAW_DIR / "IDS_mapping.csv"
PROCESSED_DIR = DATA_DIR / "processed"

REGISTRY_DIR = Path(os.getenv("MODEL_REGISTRY_DIR", BACKEND_DIR / "models" / "registry"))
SHARED_DIRNAME = "_shared"

RESOURCES_DIR = PKG_DIR / "resources"

UCI_URL = (
    "https://archive.ics.uci.edu/static/public/296/"
    "diabetes+130-us+hospitals+for+years+1999-2008.zip"
)
DATASET_NAME = "UCI Diabetes 130-US Hospitals (1999-2008)"
DATASET_CITATION = (
    "Strack B. et al. (2014) Impact of HbA1c Measurement on Hospital Readmission Rates: "
    "Analysis of 70,000 Clinical Database Patient Records. BioMed Research International, 781670. "
    "Data: UCI Machine Learning Repository, CC BY 4.0."
)

SEED = 42
TEST_SIZE = 0.20
CV_FOLDS = 5

MODEL_NAMES = ("logreg", "random_forest", "grad_boost", "xgboost", "catboost", "mlp", "ft_transformer", "ensemble")
MODEL_DISPLAY = {
    "logreg": "Logistic Regression",
    "random_forest": "Random Forest",
    "grad_boost": "Gradient Boosting",
    "xgboost": "XGBoost",
    "catboost": "CatBoost",
    "mlp": "Neural Net (MLP)",
    "ft_transformer": "FT-Transformer",
    "ensemble": "Stacked Ensemble",
}
