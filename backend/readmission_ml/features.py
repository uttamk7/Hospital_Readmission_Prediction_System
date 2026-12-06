"""Row-wise feature engineering shared by training and serving.

`engineer()` learns nothing from data, so it is safe to apply before splitting and is
embedded as the first step of every saved pipeline. Anything learned from data
(imputation, encoding, scaling) lives in the sklearn ColumnTransformer instead.
"""

from __future__ import annotations

import math

import pandas as pd

MED_COLS: list[str] = [
    "metformin", "repaglinide", "nateglinide", "chlorpropamide", "glimepiride",
    "acetohexamide", "glipizide", "glyburide", "tolbutamide", "pioglitazone",
    "rosiglitazone", "acarbose", "miglitol", "troglitazone", "tolazamide",
    "insulin", "glyburide-metformin", "glipizide-metformin",
    "glimepiride-pioglitazone", "metformin-rosiglitazone", "metformin-pioglitazone",
]  # examide and citoglipton are constant ("No") in the data and are dropped.

# Medications common enough to keep as individual categorical features.
KEY_MEDS: list[str] = ["metformin", "insulin", "glipizide", "glyburide", "pioglitazone", "rosiglitazone", "glimepiride"]

# Patient history inside the health system's own records, known at discharge: how many earlier
# admissions the patient had, and how many of them were followed by a readmission.
HISTORY: list[str] = ["prior_encounters", "prior_readmissions_30d", "prior_readmissions_any"]

NUMERIC: list[str] = [
    "time_in_hospital", "num_lab_procedures", "num_procedures", "num_medications",
    "number_outpatient", "number_emergency", "number_inpatient", "number_diagnoses",
    "age_num", "total_visits", "n_med_changes", "n_meds_active", *HISTORY,
]
CATEGORICAL: list[str] = [
    "race", "gender", "admission_type_id", "discharge_disposition_id", "admission_source_id",
    "medical_specialty", "diag_1_grp", "diag_2_grp", "diag_3_grp", "max_glu_serum", "A1Cresult",
    *KEY_MEDS, "change", "diabetesMed",
]
# High-cardinality 3-digit ICD-9 categories (~700 levels): target-encoded for linear/tree models,
# native categoricals for CatBoost, learned embeddings for the neural networks.
CODES: list[str] = ["diag_1_code", "diag_2_code", "diag_3_code"]
FEATURES: list[str] = NUMERIC + CATEGORICAL + CODES

# Raw input columns the pipeline needs (this is the API request contract).
RAW_INPUT_COLUMNS: list[str] = [
    "race", "gender", "age", "admission_type_id", "discharge_disposition_id", "admission_source_id",
    "time_in_hospital", "medical_specialty", "num_lab_procedures", "num_procedures", "num_medications",
    "number_outpatient", "number_emergency", "number_inpatient", "diag_1", "diag_2", "diag_3",
    "number_diagnoses", "max_glu_serum", "A1Cresult", *MED_COLS, "change", "diabetesMed", *HISTORY,
]

AGE_BRACKETS = ["[0-10)", "[10-20)", "[20-30)", "[30-40)", "[40-50)", "[50-60)",
                "[60-70)", "[70-80)", "[80-90)", "[90-100)"]

DIAG_GROUPS = ["Circulatory", "Respiratory", "Digestive", "Diabetes", "Injury",
               "Musculoskeletal", "Genitourinary", "Neoplasms", "Other", "Missing"]

FEATURE_LABELS: dict[str, str] = {
    "time_in_hospital": "Length of stay (days)",
    "num_lab_procedures": "Lab procedures",
    "num_procedures": "Procedures (non-lab)",
    "num_medications": "Medications administered",
    "number_outpatient": "Outpatient visits (prior year)",
    "number_emergency": "Emergency visits (prior year)",
    "number_inpatient": "Inpatient admissions (prior year)",
    "number_diagnoses": "Number of diagnoses",
    "age_num": "Age",
    "total_visits": "Total prior visits",
    "n_med_changes": "Diabetes medication changes",
    "n_meds_active": "Active diabetes medications",
    "race": "Race",
    "gender": "Gender",
    "admission_type_id": "Admission type",
    "discharge_disposition_id": "Discharge destination",
    "admission_source_id": "Admission source",
    "medical_specialty": "Admitting specialty",
    "diag_1_grp": "Primary diagnosis group",
    "diag_2_grp": "Secondary diagnosis group",
    "diag_3_grp": "Additional diagnosis group",
    "max_glu_serum": "Max glucose serum",
    "A1Cresult": "HbA1c result",
    "metformin": "Metformin",
    "insulin": "Insulin",
    "glipizide": "Glipizide",
    "glyburide": "Glyburide",
    "pioglitazone": "Pioglitazone",
    "rosiglitazone": "Rosiglitazone",
    "glimepiride": "Glimepiride",
    "change": "Diabetes medication changed",
    "diabetesMed": "On diabetes medication",
    "prior_encounters": "Earlier admissions on record",
    "prior_readmissions_30d": "Earlier 30-day readmissions",
    "prior_readmissions_any": "Earlier readmissions (any time)",
    "diag_1_code": "Primary diagnosis code",
    "diag_2_code": "Secondary diagnosis code",
    "diag_3_code": "Additional diagnosis code",
}


def icd9_group(code: object) -> str:
    """Map an ICD-9 code to one of nine clinical groups (Strack et al., 2014)."""
    if code is None:
        return "Missing"
    if isinstance(code, float) and math.isnan(code):
        return "Missing"
    s = str(code).strip()
    if s in ("", "?", "nan", "None"):
        return "Missing"
    if s[0] in ("V", "E", "v", "e"):
        return "Other"
    try:
        iv = int(float(s))
    except ValueError:
        return "Other"
    if 390 <= iv <= 459 or iv == 785:
        return "Circulatory"
    if 460 <= iv <= 519 or iv == 786:
        return "Respiratory"
    if 520 <= iv <= 579 or iv == 787:
        return "Digestive"
    if iv == 250:
        return "Diabetes"
    if 800 <= iv <= 999:
        return "Injury"
    if 710 <= iv <= 739:
        return "Musculoskeletal"
    if 580 <= iv <= 629 or iv == 788:
        return "Genitourinary"
    if 140 <= iv <= 239:
        return "Neoplasms"
    return "Other"


def icd9_category(code: object) -> str:
    """'250.83' -> '250', 'V57' -> 'V57', missing -> 'Missing'."""
    if code is None or (isinstance(code, float) and math.isnan(code)):
        return "Missing"
    s = str(code).strip().upper()
    if s in ("", "?", "NAN", "NONE"):
        return "Missing"
    return s.split(".")[0]


def age_to_num(bracket: pd.Series) -> pd.Series:
    """'[70-80)' -> 75."""
    return bracket.astype(str).str.extract(r"\[(\d+)-", expand=False).astype(float) + 5


def engineer(df: pd.DataFrame) -> pd.DataFrame:
    """Derive model features from raw columns. Pure and row-wise."""
    out = df.copy()
    for col in MED_COLS:
        if col not in out.columns:
            out[col] = "No"
    out["age_num"] = age_to_num(out["age"])
    out["total_visits"] = out[["number_outpatient", "number_emergency", "number_inpatient"]].sum(axis=1)
    for c in ("diag_1", "diag_2", "diag_3"):
        out[f"{c}_grp"] = out[c].map(icd9_group)
        out[f"{c}_code"] = out[c].map(icd9_category)
    for c in HISTORY:
        out[c] = pd.to_numeric(out[c], errors="coerce").fillna(0) if c in out.columns else 0
    meds = out[MED_COLS].astype(object).where(out[MED_COLS].notna(), "No")
    out["n_med_changes"] = meds.isin(["Up", "Down"]).sum(axis=1)
    out["n_meds_active"] = (meds != "No").sum(axis=1)
    cats = out[CATEGORICAL + CODES].astype(object)
    out[CATEGORICAL + CODES] = cats.where(cats.notna(), "Missing").astype(str)
    out[NUMERIC] = out[NUMERIC].astype(float)
    return out[FEATURES]


def age_band(age_num: pd.Series) -> pd.Series:
    """Coarse age bands used in the fairness audit."""
    return pd.cut(age_num, bins=[0, 40, 65, 80, 200], right=False,
                  labels=["<40", "40-64", "65-79", "80+"]).astype(str)
