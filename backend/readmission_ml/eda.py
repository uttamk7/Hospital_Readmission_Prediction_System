"""Exploratory data analysis summary (served to the UI and used for report tables)."""

from __future__ import annotations

import numpy as np
import pandas as pd
from scipy import stats

from .features import NUMERIC, age_to_num, engineer, icd9_group


def _rate_table(df: pd.DataFrame, col: str, order: list | None = None, labels: dict | None = None,
                min_n: int = 30) -> list[dict]:
    g = df.groupby(col, observed=True)["target"].agg(["size", "mean"]).reset_index()
    g = g[g["size"] >= min_n]
    if order is not None:
        g[col] = pd.Categorical(g[col].astype(str), categories=[str(o) for o in order], ordered=True)
        g = g.sort_values(col)
    else:
        g = g.sort_values("size", ascending=False)
    rows = []
    # zip over columns (not iterrows) so integer IDs are not upcast to floats like "1.0".
    for key, size, mean in zip(g[col].astype(str), g["size"], g["mean"], strict=True):
        rows.append({
            "group": key,
            "label": (labels or {}).get(key, key),
            "n": int(size),
            "readmit_rate": round(float(mean), 5),
        })
    return rows


def _bucket(series: pd.Series, cap: int) -> pd.Series:
    s = series.clip(upper=cap).astype(int).astype(str)
    return s.where(series < cap, f"{cap}+")


def build_eda_summary(raw: pd.DataFrame, clean: pd.DataFrame, lookups: dict) -> dict:
    df = clean.copy()
    df["diag_1_grp"] = df["diag_1"].map(icd9_group)
    df["inpatient_bucket"] = _bucket(df["number_inpatient"], 5)
    df["emergency_bucket"] = _bucket(df["number_emergency"], 3)
    df["los_bucket"] = df["time_in_hospital"].astype(int).astype(str)
    df["meds_bucket"] = pd.cut(df["num_medications"], [0, 10, 15, 20, 25, 30, 200], right=False,
                               labels=["<10", "10-14", "15-19", "20-24", "25-29", "30+"]).astype(str)

    enc_per_patient = clean.groupby("patient_nbr").size()
    epp = enc_per_patient.clip(upper=5).value_counts().sort_index()

    missing = []
    for col in raw.columns:
        rate = float(raw[col].isna().mean())
        if rate > 0:
            missing.append({"column": col, "missing_rate": round(rate, 5)})
    missing.sort(key=lambda r: -r["missing_rate"])

    disc_labels = lookups.get("discharge_disposition_id", {})
    adm_labels = lookups.get("admission_type_id", {})
    src_labels = lookups.get("admission_source_id", {})

    feats = engineer(clean)
    corr = feats[NUMERIC].corr().round(3)

    # Univariate association tests (for the report's methodology/results).
    tests = []
    for col in NUMERIC:
        a = feats.loc[clean["target"] == 1, col]
        b = feats.loc[clean["target"] == 0, col]
        u = stats.mannwhitneyu(a, b, alternative="two-sided")
        tests.append({"feature": col, "test": "Mann-Whitney U", "statistic": float(u.statistic),
                      "p_value": float(u.pvalue), "mean_readmitted": round(float(a.mean()), 4),
                      "mean_not_readmitted": round(float(b.mean()), 4)})
    for col in ["race", "gender", "admission_type_id", "discharge_disposition_id", "admission_source_id",
                "A1Cresult", "max_glu_serum", "change", "diabetesMed", "diag_1_grp", "insulin", "metformin"]:
        ct = pd.crosstab(feats[col], clean["target"])
        chi2, pval, dof, _ = stats.chi2_contingency(ct)
        n = ct.to_numpy().sum()
        cramers_v = float(np.sqrt(chi2 / (n * (min(ct.shape) - 1)))) if min(ct.shape) > 1 else 0.0
        tests.append({"feature": col, "test": "Chi-square", "statistic": float(chi2), "dof": int(dof),
                      "p_value": float(pval), "cramers_v": round(cramers_v, 4)})

    return {
        "overview": {
            "raw_encounters": int(len(raw)),
            "raw_patients": int(raw["patient_nbr"].nunique()),
            "encounters": int(len(clean)),
            "patients": int(clean["patient_nbr"].nunique()),
            "raw_columns": int(raw.shape[1]),
            "positive_rate": round(float(clean["target"].mean()), 5),
            "years": "1999-2008",
            "hospitals": 130,
        },
        "class_balance_3way": [
            {"label": k, "n": int(v), "rate": round(float(v / len(raw)), 5)}
            for k, v in raw["readmitted"].value_counts().items()
        ],
        "class_balance_binary": [
            {"label": "Readmitted <30 days", "n": int(clean["target"].sum())},
            {"label": "Not readmitted <30 days", "n": int((1 - clean["target"]).sum())},
        ],
        "encounters_per_patient": [
            {"encounters": (f"{int(k)}+" if k == 5 else str(int(k))), "patients": int(v)} for k, v in epp.items()
        ],
        "by_age": _rate_table(df, "age", order=sorted(df["age"].unique(), key=lambda s: age_to_num(pd.Series([s]))[0])),
        "by_gender": _rate_table(df, "gender"),
        "by_race": _rate_table(df.assign(race=df["race"].fillna("Missing")), "race"),
        "by_number_inpatient": _rate_table(df, "inpatient_bucket", order=["0", "1", "2", "3", "4", "5+"]),
        "by_number_emergency": _rate_table(df, "emergency_bucket", order=["0", "1", "2", "3+"]),
        "by_time_in_hospital": _rate_table(df, "los_bucket", order=[str(i) for i in range(1, 15)]),
        "by_num_medications": _rate_table(df, "meds_bucket", order=["<10", "10-14", "15-19", "20-24", "25-29", "30+"]),
        "by_a1c": _rate_table(df, "A1Cresult", order=["None", "Norm", ">7", ">8"]),
        "by_max_glu_serum": _rate_table(df, "max_glu_serum", order=["None", "Norm", ">200", ">300"]),
        "by_change": _rate_table(df, "change"),
        "by_diabetes_med": _rate_table(df, "diabetesMed"),
        "by_insulin": _rate_table(df, "insulin", order=["No", "Steady", "Up", "Down"]),
        "by_discharge": _rate_table(df, "discharge_disposition_id", labels=disc_labels, min_n=100)[:12],
        "by_admission_type": _rate_table(df, "admission_type_id", labels=adm_labels, min_n=100),
        "by_admission_source": _rate_table(df, "admission_source_id", labels=src_labels, min_n=100)[:10],
        "by_primary_diagnosis": _rate_table(df, "diag_1_grp"),
        "missingness": missing,
        "numeric_summary": [
            {
                "feature": c,
                "mean": round(float(feats[c].mean()), 4),
                "median": float(feats[c].median()),
                "std": round(float(feats[c].std()), 4),
                "min": float(feats[c].min()),
                "max": float(feats[c].max()),
            }
            for c in NUMERIC
        ],
        "correlation": {"features": NUMERIC, "matrix": corr.to_numpy().tolist()},
        "univariate_tests": tests,
    }
