import math

import pandas as pd
import pytest

from readmission_ml.clean import EXPIRED_OR_HOSPICE, apply_cohort_rules
from readmission_ml.features import (
    CATEGORICAL,
    FEATURES,
    MED_COLS,
    NUMERIC,
    RAW_INPUT_COLUMNS,
    age_band,
    engineer,
    icd9_group,
)
from readmission_ml.ingest import load_raw
from tests.conftest import SAMPLE_CSV


@pytest.mark.parametrize(
    "code,group",
    [
        ("428", "Circulatory"), ("459.9", "Circulatory"), ("785", "Circulatory"),
        ("486", "Respiratory"), ("786", "Respiratory"),
        ("530", "Digestive"), ("787", "Digestive"),
        ("250", "Diabetes"), ("250.83", "Diabetes"), ("250.02", "Diabetes"),
        ("820", "Injury"), ("996", "Injury"),
        ("715", "Musculoskeletal"), ("599", "Genitourinary"), ("788", "Genitourinary"),
        ("162", "Neoplasms"), ("38", "Other"), ("8", "Other"),
        ("V57", "Other"), ("E909", "Other"), ("?", "Missing"), (None, "Missing"),
        (float("nan"), "Missing"), ("", "Missing"), ("garbage", "Other"),
    ],
)
def test_icd9_group(code, group):
    assert icd9_group(code) == group


@pytest.fixture(scope="module")
def raw():
    return load_raw(SAMPLE_CSV)


def test_none_is_a_category_not_missing(raw):
    # "None" in A1Cresult means "not measured" and must survive CSV parsing.
    assert "None" in set(raw["A1Cresult"])
    assert raw["A1Cresult"].isna().sum() == 0


def test_cohort_rules(raw):
    clean = apply_cohort_rules(raw)
    assert not clean["discharge_disposition_id"].isin(EXPIRED_OR_HOSPICE).any()
    assert set(clean["gender"]) <= {"Male", "Female"}
    assert ((clean["readmitted"] == "<30") == (clean["target"] == 1)).all()
    assert len(clean) < len(raw)


def test_engineer_output_contract(raw):
    out = engineer(apply_cohort_rules(raw)[RAW_INPUT_COLUMNS].head(200))
    assert list(out.columns) == FEATURES
    assert out[NUMERIC].isna().sum().sum() == 0
    assert out[CATEGORICAL].isna().sum().sum() == 0
    assert (out["n_meds_active"] >= 0).all()


def test_engineer_values():
    row = {c: "No" for c in MED_COLS}
    row.update({"race": None, "gender": "Female", "age": "[70-80)", "admission_type_id": 1,
                "discharge_disposition_id": 1, "admission_source_id": 7, "time_in_hospital": 3,
                "medical_specialty": None, "num_lab_procedures": 40, "num_procedures": 0, "num_medications": 12,
                "number_outpatient": 1, "number_emergency": 2, "number_inpatient": 3, "diag_1": "428",
                "diag_2": None, "diag_3": "250.01", "number_diagnoses": 8, "max_glu_serum": "None",
                "A1Cresult": ">8", "change": "Ch", "diabetesMed": "Yes"})
    row["insulin"] = "Up"
    row["metformin"] = "Steady"
    out = engineer(pd.DataFrame([row])).iloc[0]
    assert out["age_num"] == 75
    assert out["total_visits"] == 6
    assert out["diag_1_grp"] == "Circulatory"
    assert out["diag_2_grp"] == "Missing"
    assert out["diag_3_grp"] == "Diabetes"
    assert out["n_med_changes"] == 1
    assert out["n_meds_active"] == 2
    assert out["race"] == "Missing"
    assert out["admission_type_id"] == "1"


def test_engineer_tolerates_missing_med_columns():
    row = {c: None for c in RAW_INPUT_COLUMNS if c not in MED_COLS and not c.startswith('prior_')}
    row.update({"age": "[50-60)", "number_outpatient": 0, "number_emergency": 0, "number_inpatient": 0,
                "time_in_hospital": 1, "num_lab_procedures": 1, "num_procedures": 0, "num_medications": 1,
                "number_diagnoses": 1})
    out = engineer(pd.DataFrame([row]))
    assert out["n_meds_active"].iloc[0] == 0
    assert not math.isnan(out["age_num"].iloc[0])


def test_age_band():
    s = age_band(pd.Series([35.0, 45.0, 75.0, 95.0]))
    assert list(s) == ["<40", "40-64", "65-79", "80+"]


def test_history_features_use_only_earlier_encounters():
    from readmission_ml.clean import add_history_features

    df = pd.DataFrame({"encounter_id": [3, 1, 2, 4], "patient_nbr": [7, 7, 7, 8],
                       "readmitted": ["NO", "<30", ">30", "<30"]})
    out = add_history_features(df).set_index("encounter_id")
    assert out.loc[1, "prior_encounters"] == 0 and out.loc[1, "prior_readmissions_30d"] == 0
    assert out.loc[2, "prior_encounters"] == 1 and out.loc[2, "prior_readmissions_30d"] == 1
    assert out.loc[3, "prior_readmissions_any"] == 2 and out.loc[3, "prior_readmissions_30d"] == 1
    assert out.loc[4, "prior_encounters"] == 0  # own outcome never counted


def test_icd9_category():
    from readmission_ml.features import icd9_category

    assert icd9_category("250.83") == "250"
    assert icd9_category("v57") == "V57"
    assert icd9_category("?") == "Missing"
