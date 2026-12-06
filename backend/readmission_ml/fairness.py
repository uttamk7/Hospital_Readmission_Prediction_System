"""Subgroup performance audit (equal opportunity / FPR gaps)."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

from .evaluate import threshold_metrics
from .features import age_band, age_to_num

MIN_GROUP_SIZE = 100


def subgroup_table(y: np.ndarray, p: np.ndarray, groups: pd.Series, t: float) -> list[dict]:
    rows = []
    y = np.asarray(y).astype(int)
    p = np.asarray(p, dtype=float)
    g = groups.astype(str).to_numpy()
    for level in sorted(set(g)):
        mask = g == level
        n = int(mask.sum())
        yy, pp = y[mask], p[mask]
        m = threshold_metrics(yy, pp, t)
        auc = float(roc_auc_score(yy, pp)) if 0 < yy.sum() < len(yy) else None
        rows.append({
            "group": level,
            "n": n,
            "base_rate": round(float(yy.mean()), 5) if n else None,
            "mean_predicted": round(float(pp.mean()), 5) if n else None,
            "roc_auc": round(auc, 5) if auc is not None else None,
            "recall": round(m["recall"], 5),
            "fpr": round(1 - m["specificity"], 5),
            "precision": round(m["precision"], 5),
            "flagged_rate": round(m["flagged_rate"], 5),
            "reliable": n >= MIN_GROUP_SIZE,
        })
    return rows


def fairness_report(raw_test: pd.DataFrame, y: np.ndarray, p: np.ndarray, t: float) -> dict:
    attrs = {
        "gender": raw_test["gender"],
        "race": raw_test["race"].fillna("Missing"),
        "age_band": age_band(age_to_num(raw_test["age"])),
    }
    out = {"threshold": t, "min_reliable_group_size": MIN_GROUP_SIZE, "attributes": {}}
    for name, series in attrs.items():
        table = subgroup_table(y, p, series.reset_index(drop=True), t)
        reliable = [r for r in table if r["reliable"]]
        recalls = [r["recall"] for r in reliable]
        fprs = [r["fpr"] for r in reliable]
        aucs = [r["roc_auc"] for r in reliable if r["roc_auc"] is not None]
        out["attributes"][name] = {
            "groups": table,
            "equal_opportunity_gap": round(max(recalls) - min(recalls), 5) if recalls else None,
            "fpr_gap": round(max(fprs) - min(fprs), 5) if fprs else None,
            "auc_gap": round(max(aucs) - min(aucs), 5) if aucs else None,
        }
    return out
