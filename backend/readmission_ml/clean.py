"""Cohort rules and target definition."""

from __future__ import annotations

import pandas as pd

# Discharge dispositions where a 30-day readmission is impossible (death / hospice).
EXPIRED_OR_HOSPICE = {11, 13, 14, 19, 20, 21}


def add_history_features(df: pd.DataFrame) -> pd.DataFrame:
    """Per-patient history from *earlier* encounters only (encounter_id is chronological).

    prior_readmissions_30d / _any count earlier encounters that were followed by a readmission.
    That readmission happened at or before the current admission, so it is known at discharge
    (the current encounter's own outcome is never used).
    """
    out = df.sort_values("encounter_id").copy()
    g = out.groupby("patient_nbr", sort=False)
    is30 = (out["readmitted"] == "<30").astype(int)
    anyr = (out["readmitted"] != "NO").astype(int)
    out["prior_encounters"] = g.cumcount()
    out["prior_readmissions_30d"] = is30.groupby(out["patient_nbr"]).cumsum() - is30
    out["prior_readmissions_any"] = anyr.groupby(out["patient_nbr"]).cumsum() - anyr
    return out.sort_index()


def apply_cohort_rules(df: pd.DataFrame) -> pd.DataFrame:
    """Remove encounters that cannot be readmitted and invalid rows; add the binary target.

    target = 1 when the patient was readmitted in < 30 days; ">30" and "NO" are negatives.
    """
    # History is computed on all encounters first, so excluded encounters still count as history.
    df = add_history_features(df)
    out = df[~df["discharge_disposition_id"].isin(EXPIRED_OR_HOSPICE)]
    out = out[out["gender"].isin(["Male", "Female"])]
    out = out.copy()
    out["target"] = (out["readmitted"] == "<30").astype("int8")
    return out.reset_index(drop=True)


def first_encounter_only(df: pd.DataFrame) -> pd.DataFrame:
    """Keep each patient's first encounter (encounter_id is monotonic in time)."""
    return df.sort_values("encounter_id").drop_duplicates("patient_nbr", keep="first").reset_index(drop=True)


def cohort_report(raw: pd.DataFrame, clean: pd.DataFrame) -> dict:
    removed_expired = int(raw["discharge_disposition_id"].isin(EXPIRED_OR_HOSPICE).sum())
    removed_gender = int((~raw["gender"].isin(["Male", "Female"])).sum())
    return {
        "raw_encounters": int(len(raw)),
        "raw_patients": int(raw["patient_nbr"].nunique()),
        "removed_expired_or_hospice": removed_expired,
        "removed_invalid_gender": removed_gender,
        "final_encounters": int(len(clean)),
        "final_patients": int(clean["patient_nbr"].nunique()),
        "positive_rate": float(clean["target"].mean()),
        "positives": int(clean["target"].sum()),
    }
