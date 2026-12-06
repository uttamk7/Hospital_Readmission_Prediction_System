"""Supplementary experiments on the training split (test set untouched).

    python -m readmission_ml.experiments [--folds 5]

X2  Imbalance handling: class weighting vs no weighting vs SMOTENC (LR and GB)       -> RQ4
X3  Sensitivity: first encounter per patient only (GB)
X4  Ablation: remove prior-utilisation features (outpatient/emergency/inpatient) (GB)
X5  Ablation: remove race (GB)                                                       -> fairness discussion

Each variant reuses the tuned hyper-parameters of the latest registered model and is scored
with the same patient-grouped stratified folds. Results go to <registry>/_shared/experiments.json.
"""

from __future__ import annotations

import argparse
import logging
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from imblearn.over_sampling import SMOTENC
from imblearn.pipeline import Pipeline as ImbPipeline
from sklearn.base import clone
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import GroupShuffleSplit, StratifiedGroupKFold
from sklearn.preprocessing import FunctionTransformer

from .clean import apply_cohort_rules, first_encounter_only
from .config import RAW_CSV, REGISTRY_DIR, SEED, TEST_SIZE
from .evaluate import threshold_metrics
from .features import CATEGORICAL, CODES, FEATURES, RAW_INPUT_COLUMNS, engineer
from .ingest import load_raw
from .models import get_specs
from .preprocess import build_pipeline, build_preprocessor
from .registry import read_json, read_manifest, shared_dir, version_dir, write_json

log = logging.getLogger("readmission_ml.experiments")


def _zero_utilisation(df: pd.DataFrame) -> pd.DataFrame:
    return df.assign(number_outpatient=0, number_emergency=0, number_inpatient=0)


def _drop_race(df: pd.DataFrame) -> pd.DataFrame:
    return df.assign(race=None)


def _tuned_estimator(name: str, registry: Path):
    spec = get_specs()[name]
    est = clone(spec.estimator)
    manifest = read_manifest(registry)
    versions = [v for v in manifest["versions"] if v["name"] == name]
    if versions:
        card = read_json(version_dir(name, versions[-1]["version"], registry) / "model_card.json")
        params = {k: v for k, v in card["hyperparameters"].items() if k in est.get_params()}
        est.set_params(**params)
    return est, spec.explainer == "linear"


def _cv_score(pipe, X: pd.DataFrame, y: np.ndarray, groups: np.ndarray, folds: int) -> dict:
    cv = StratifiedGroupKFold(n_splits=folds, shuffle=True, random_state=SEED)
    aucs, aps, briers, recs, precs, flagged = [], [], [], [], [], []
    for tr, va in cv.split(X, y, groups):
        m = clone(pipe).fit(X.iloc[tr], y[tr])
        p = m.predict_proba(X.iloc[va])[:, 1]
        aucs.append(roc_auc_score(y[va], p))
        aps.append(average_precision_score(y[va], p))
        briers.append(brier_score_loss(y[va], p))
        tm = threshold_metrics(y[va], p, 0.5)
        recs.append(tm["recall"])
        precs.append(tm["precision"])
        flagged.append(tm["flagged_rate"])

    def ms(v):
        return {"mean": round(float(np.mean(v)), 5), "std": round(float(np.std(v)), 5)}

    return {"roc_auc": ms(aucs), "pr_auc": ms(aps), "brier_uncalibrated": ms(briers),
            "recall_at_0_5": ms(recs), "precision_at_0_5": ms(precs), "flagged_at_0_5": ms(flagged)}


def run(args: argparse.Namespace) -> dict:
    t0 = time.time()
    registry = Path(args.registry)
    raw = load_raw(Path(args.data))
    clean = apply_cohort_rules(raw)
    gss = GroupShuffleSplit(n_splits=1, test_size=TEST_SIZE, random_state=SEED)
    tr_idx, _ = next(gss.split(clean, clean["target"], groups=clean["patient_nbr"]))
    train = clean.iloc[tr_idx].reset_index(drop=True)
    if args.sample:
        keep = train["patient_nbr"].drop_duplicates().sample(n=args.sample, random_state=SEED)
        train = train[train["patient_nbr"].isin(keep)].reset_index(drop=True)
    X, y, g = train[RAW_INPUT_COLUMNS], train["target"].to_numpy(), train["patient_nbr"].to_numpy()
    cat_idx = [FEATURES.index(c) for c in CATEGORICAL + CODES]
    results = []

    def record(exp_id: str, model: str, variant: str, pipe, Xv=X, yv=y, gv=g, note: str = "") -> None:
        ts = time.time()
        scores = _cv_score(pipe, Xv, yv, gv, args.folds)
        results.append({"experiment": exp_id, "model": model, "variant": variant, "n_rows": int(len(Xv)),
                        "positive_rate": round(float(yv.mean()), 5), "seconds": round(time.time() - ts, 1),
                        "note": note, **scores})
        log.info("%s %-13s %-34s AUC %.4f +/- %.4f  AP %.4f  recall@0.5 %.3f", exp_id, model, variant,
                 scores["roc_auc"]["mean"], scores["roc_auc"]["std"], scores["pr_auc"]["mean"],
                 scores["recall_at_0_5"]["mean"])

    for name in ("logreg", "grad_boost"):
        est, scale = _tuned_estimator(name, registry)
        record("X2", name, "class weighting (balanced)", build_pipeline(clone(est), scale))
        record("X2", name, "no imbalance handling", build_pipeline(clone(est).set_params(class_weight=None), scale))
        smote = ImbPipeline([
            ("features", FunctionTransformer(engineer, validate=False)),
            ("smote", SMOTENC(categorical_features=cat_idx, random_state=SEED, k_neighbors=5)),
            ("prep", build_preprocessor(scale)),
            ("clf", clone(est).set_params(class_weight=None)),
        ])
        record("X2", name, "SMOTENC oversampling (train folds only)", smote)

    gb, _ = _tuned_estimator("grad_boost", registry)
    first = first_encounter_only(train)
    record("X3", "grad_boost", "first encounter per patient only", build_pipeline(clone(gb), False),
           first[RAW_INPUT_COLUMNS], first["target"].to_numpy(), first["patient_nbr"].to_numpy(),
           "Strack et al. (2014) design; removes within-patient dependence")
    no_util = build_pipeline(clone(gb), False)
    no_util.steps.insert(0, ("ablate", FunctionTransformer(_zero_utilisation, validate=False)))
    record("X4", "grad_boost", "without prior-utilisation features", no_util,
           note="number_outpatient / number_emergency / number_inpatient (and total_visits) neutralised")
    no_race = build_pipeline(clone(gb), False)
    no_race.steps.insert(0, ("ablate", FunctionTransformer(_drop_race, validate=False)))
    record("X5", "grad_boost", "without race", no_race, note="race set to 'Missing' for every encounter")

    out = {"folds": args.folds, "cv": f"StratifiedGroupKFold({args.folds}) on the training split",
           "threshold_note": "recall/precision at 0.5 use uncalibrated probabilities to show the effect of "
                             "imbalance handling on the default decision rule",
           "results": results, "minutes": round((time.time() - t0) / 60, 1)}
    write_json(shared_dir(registry) / "experiments.json", out)
    log.info("Experiments done in %.1f min", out["minutes"])
    return out


def main(argv: list[str] | None = None) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s | %(message)s",
                        stream=sys.stdout)
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument("--registry", default=str(REGISTRY_DIR))
    ap.add_argument("--data", default=str(RAW_CSV))
    ap.add_argument("--sample", type=int, default=None, help="subsample N training patients (smoke tests)")
    run(ap.parse_args(argv))


if __name__ == "__main__":
    main()
