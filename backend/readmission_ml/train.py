"""End-to-end training pipeline.

    python -m readmission_ml.train                 # full run (all three models)
    python -m readmission_ml.train --quick         # fast smoke run on a sample

Steps: ingest -> cohort rules -> EDA summary -> patient-grouped train/test split ->
for each of LR / RF / GB: randomized search with StratifiedGroupKFold -> out-of-fold
predictions -> Platt calibration -> threshold selection -> held-out test evaluation with
bootstrap CIs -> SHAP explanations -> fairness audit -> versioned registry artefacts.
"""

from __future__ import annotations

import argparse
import json
import logging
import platform
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd
import shap
import sklearn
from sklearn.base import clone
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.model_selection import (
    GroupShuffleSplit,
    RandomizedSearchCV,
    StratifiedGroupKFold,
    cross_val_predict,
)

from . import figures
from .calibration import CalibratedModel, PlattCalibrator, StackedModel
from .clean import apply_cohort_rules, cohort_report
from .config import (
    CV_FOLDS,
    DATASET_CITATION,
    DATASET_NAME,
    IDS_CSV,
    MODEL_DISPLAY,
    PROCESSED_DIR,
    RAW_CSV,
    REGISTRY_DIR,
    RESOURCES_DIR,
    SEED,
    TEST_SIZE,
)
from .eda import build_eda_summary
from .evaluate import (
    binary_metrics,
    bootstrap_ci,
    calibration_points,
    choose_threshold,
    paired_auc_test,
    pr_points,
    roc_points,
    threshold_table,
)
from .explain import logreg_odds_ratios, make_explainer
from .fairness import fairness_report
from .features import CATEGORICAL, CODES, NUMERIC, RAW_INPUT_COLUMNS, icd9_group
from .ingest import download_if_missing, file_sha256, load_id_mappings, load_raw
from .models import ALL_MODELS, get_specs
from .registry import (
    next_version,
    save_model,
    shared_dir,
    update_manifest,
    version_dir,
    write_json,
)

log = logging.getLogger("readmission_ml.train")

INTENDED_USE = (
    "Decision support for prioritising post-discharge follow-up (transitional care) for adult "
    "diabetic inpatients. Research prototype for an academic capstone; not a medical device and "
    "not for clinical decision-making."
)
LIMITATIONS = [
    "Trained on diabetic inpatient encounters from 130 US hospitals, 1999-2008; may not transfer to other populations or eras.",
    "Administrative/EHR fields only: no vital signs, detailed labs (beyond HbA1c and glucose), social factors or clinical notes.",
    "Readmissions to hospitals outside the network are not observed in the data.",
    "Encounter-level bootstrap CIs; patients with several encounters make samples mildly dependent.",
    "Subgroup results for small groups (n < 100) are unreliable and are flagged as such.",
]


def _json_safe_params(params: dict) -> dict:
    out = {}
    for k, v in params.items():
        key = k.replace("clf__", "")
        if isinstance(v, np.generic):
            v = v.item()
        out[key] = v
    return out


def _payload_from_raw(row: pd.Series) -> dict:
    """Convert a raw dataset row into the API request shape."""
    d = {}
    for c in RAW_INPUT_COLUMNS:
        v = row[c]
        if pd.isna(v):
            v = "?" if c.startswith("diag_") else "Missing"
        elif isinstance(v, np.generic):
            v = v.item()
        d[c] = v
    return d


def _logit(p: np.ndarray) -> np.ndarray:
    p = np.clip(np.asarray(p, dtype=float), 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def _finalise(ctx: dict, *, name: str, display: str, algorithm: str, family: str, explainer_kind: str, model,
              oof: np.ndarray, p_raw: np.ndarray, fold_auc: list[float], fold_ap: list[float],
              hyperparameters: dict, search_info: dict, calibration: dict, notes: list[str], extra: dict,
              t0: float) -> dict:
    """Threshold, test evaluation with CIs, explanations, fairness, figures and registry artefacts."""
    args, registry = ctx["args"], ctx["registry"]
    X_test, y_test, y_train = ctx["X_test"], ctx["y_test"], ctx["y_train"]
    threshold, rationale = choose_threshold(y_train, oof, args.threshold_strategy)
    high_min = float(max(np.quantile(oof, 0.90), threshold + 0.01))

    p = model.predict_proba(X_test)[:, 1]
    m_test = binary_metrics(y_test, p, threshold)
    m_test["brier_uncalibrated"] = float(np.mean((p_raw - y_test) ** 2))
    ci = bootstrap_ci(y_test, p, threshold, n_boot=args.bootstrap)
    m_oof = binary_metrics(y_train, oof, threshold)
    log.info("[%s] test AUC %.4f [%.4f, %.4f]  AP %.4f  Brier %.4f  recall %.3f  precision %.3f",
             name, m_test["roc_auc"], *ci["roc_auc"], m_test["pr_auc"], m_test["brier"],
             m_test["recall"], m_test["precision"])
    curves = {"roc": roc_points(y_test, p), "pr": pr_points(y_test, p), "calibration": calibration_points(y_test, p),
              "calibration_raw": calibration_points(y_test, p_raw), "base_rate": float(y_test.mean())}
    thresholds = threshold_table(y_test, p)

    explainer = make_explainer(model, explainer_kind, ctx["background"], ctx["lookups"])
    n_shap = {"permutation": 150, "tree": 400 if name == "random_forest" else 1000}.get(explainer_kind, 1000)
    if args.quick:
        n_shap = min(n_shap, 40)
    shap_sample = X_test.sample(n=min(n_shap, len(X_test)), random_state=SEED)
    shap_global = {"units": explainer.units, "n_rows": int(len(shap_sample)), "method": explainer_kind,
                   "importance": explainer.global_importance(shap_sample)}
    if name == "logreg":
        shap_global["odds_ratios"] = logreg_odds_ratios(model.pipeline, lookups=ctx["lookups"])
    fair = fairness_report(ctx["test_df"], y_test, p, threshold)

    version = next_version(name, registry)
    vdir = version_dir(name, version, registry)
    figdir = vdir / "figures"
    if not args.skip_figures:
        figures.confusion_matrix_plot(m_test, name, figdir / "confusion_matrix.png")
        figures.threshold_tradeoff(thresholds, threshold, name, figdir / "threshold_tradeoff.png")
        figures.calibration_before_after(curves, name, figdir / "calibration.png")
        figures.shap_bar(shap_global["importance"], name, explainer.units, figdir / "shap_importance.png")
        if explainer.supports_beeswarm:
            agg, Z = explainer.aggregated(shap_sample)
            figures.shap_beeswarm(explainer.shap_matrix(Z), Z, explainer.display, name,
                                  figdir / "shap_beeswarm.png")
        for attr in ("age_band", "gender", "race"):
            figures.fairness_bar(fair["attributes"][attr], attr, m_test["recall"], name,
                                 figdir / f"fairness_{attr}.png")

    train_seconds = round(time.time() - t0, 1)
    card = {
        "name": name, "version": version, "display_name": display, "algorithm": algorithm, "family": family,
        "run_id": ctx["run_id"], "created_at": datetime.now(UTC).isoformat(), "training_seconds": train_seconds,
        "environment": {"python": platform.python_version(), "sklearn": sklearn.__version__,
                        "shap": shap.__version__, "pandas": pd.__version__, "numpy": np.__version__},
        "dataset": {"name": DATASET_NAME, "citation": DATASET_CITATION, "sha256": ctx["data_sha"],
                    "cohort": ctx["cohort"], "split": ctx["split_info"], "sampled": bool(args.sample)},
        "features": {"numeric": NUMERIC, "categorical": CATEGORICAL, "codes": CODES, "raw_inputs": RAW_INPUT_COLUMNS},
        "hyperparameters": hyperparameters,
        "search": search_info,
        "cv": {"roc_auc_mean": float(np.mean(fold_auc)), "roc_auc_std": float(np.std(fold_auc)),
               "pr_auc_mean": float(np.mean(fold_ap)), "pr_auc_std": float(np.std(fold_ap)),
               "fold_roc_auc": fold_auc, "fold_pr_auc": fold_ap},
        "calibration": calibration,
        "threshold": threshold, "threshold_strategy": args.threshold_strategy, "threshold_rationale": rationale,
        "risk_tiers": {"low": f"p < {threshold:.3f} (below operating threshold)",
                       "medium": f"{threshold:.3f} <= p < {high_min:.3f}",
                       "high": f"p >= {high_min:.3f} (top decile of out-of-fold risk)",
                       "low_max": threshold, "high_min": high_min},
        "metrics_test": m_test, "metrics_test_ci95": ci, "metrics_oof": m_oof,
        "explainer": explainer_kind, "shap_units": explainer.units,
        "intended_use": INTENDED_USE, "limitations": LIMITATIONS, "notes": notes, **extra,
    }
    save_model(model, name, version, registry)
    ctx["background"].to_parquet(vdir / "background.parquet", index=False)
    write_json(vdir / "model_card.json", card)
    write_json(vdir / "metrics.json", {"test": m_test, "test_ci95": ci, "oof": m_oof, "cv": card["cv"]})
    write_json(vdir / "curves.json", curves)
    write_json(vdir / "thresholds.json", thresholds)
    write_json(vdir / "shap_global.json", shap_global)
    write_json(vdir / "fairness.json", fair)
    log.info("[%s] saved %s in %.1fs", name, vdir, train_seconds)
    return {"version": version, "card": card, "p": p, "p_raw": p_raw, "oof": oof, "curves": curves,
            "fold_auc": fold_auc, "model": model, "vdir": vdir}


def run(args: argparse.Namespace) -> dict:
    t_start = time.time()
    registry = Path(args.registry)
    shared = shared_dir(registry)
    data_path = Path(args.data)
    if data_path == RAW_CSV:
        download_if_missing()

    # ---------- 1. Ingest + cohort ----------
    log.info("Loading %s", data_path)
    raw = load_raw(data_path)
    clean = apply_cohort_rules(raw)
    if args.sample:
        keep = clean["patient_nbr"].drop_duplicates().sample(n=min(args.sample, clean["patient_nbr"].nunique()),
                                                             random_state=SEED)
        clean = clean[clean["patient_nbr"].isin(keep)].reset_index(drop=True)
    cohort = cohort_report(raw, clean)
    log.info("Cohort: %s", cohort)

    ids_path = data_path.with_name("IDS_mapping.csv")
    ids_path = ids_path if ids_path.exists() else IDS_CSV
    lookups = load_id_mappings(ids_path) if ids_path.exists() else {}
    write_json(shared / "lookups.json", lookups)
    write_json(shared / "cohort.json", cohort)

    log.info("Building EDA summary")
    eda = build_eda_summary(raw, clean, lookups)
    write_json(shared / "eda_summary.json", eda)

    # ---------- 2. Patient-grouped split ----------
    gss = GroupShuffleSplit(n_splits=1, test_size=TEST_SIZE, random_state=SEED)
    tr_idx, te_idx = next(gss.split(clean, clean["target"], groups=clean["patient_nbr"]))
    train_df = clean.iloc[tr_idx].reset_index(drop=True)
    test_df = clean.iloc[te_idx].reset_index(drop=True)
    overlap = set(train_df["patient_nbr"]) & set(test_df["patient_nbr"])
    assert not overlap, "patient leakage between train and test"
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    if not args.sample and data_path == RAW_CSV:
        train_df.to_parquet(PROCESSED_DIR / "train.parquet", index=False)
        test_df.to_parquet(PROCESSED_DIR / "test.parquet", index=False)

    X_train, y_train = train_df[RAW_INPUT_COLUMNS], train_df["target"].to_numpy()
    X_test, y_test = test_df[RAW_INPUT_COLUMNS], test_df["target"].to_numpy()
    groups = train_df["patient_nbr"].to_numpy()
    split_info = {
        "method": "GroupShuffleSplit by patient_nbr",
        "test_size": TEST_SIZE,
        "n_train": int(len(train_df)), "n_test": int(len(test_df)),
        "train_patients": int(train_df["patient_nbr"].nunique()),
        "test_patients": int(test_df["patient_nbr"].nunique()),
        "positive_rate_train": float(y_train.mean()), "positive_rate_test": float(y_test.mean()),
        "patient_overlap": 0,
    }
    write_json(shared / "split.json", split_info)
    log.info("Split: %s", split_info)

    cv = StratifiedGroupKFold(n_splits=CV_FOLDS, shuffle=True, random_state=SEED)
    specs = get_specs()
    names = [n.strip() for n in args.models.split(",") if n.strip()]
    results: dict[str, dict] = {}
    data_sha = file_sha256(data_path)
    run_id = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    rng = np.random.default_rng(SEED)

    background = X_train.sample(n=min(200, len(X_train)), random_state=SEED)
    ctx = {"args": args, "registry": registry, "run_id": run_id, "data_sha": data_sha, "cohort": cohort,
           "split_info": split_info, "lookups": lookups, "X_train": X_train, "y_train": y_train,
           "X_test": X_test, "y_test": y_test, "test_df": test_df, "background": background}

    for name in names:
        spec = specs[name]
        t0 = time.time()
        n_iter = max(1, int(round(spec.n_iter * args.n_iter_scale)))
        jobs = args.n_jobs if spec.search_jobs == -1 else spec.search_jobs
        log.info("[%s] randomized search: %d candidates x %d folds", name, n_iter, CV_FOLDS)
        pipe = spec.pipeline()
        if args.quick and spec.family == "deep":
            pipe.set_params(clf__max_epochs=3, clf__patience=2)
        if args.quick and name == "catboost":
            pipe.set_params(clf__iterations=150)
        if n_iter == 1:
            # Fixed configuration (e.g. FT-Transformer): one set of grouped out-of-fold fits gives both
            # the CV scores and the calibration data, then a single refit on all training rows.
            oof_raw = cross_val_predict(clone(pipe), X_train, y_train, groups=groups, cv=cv,
                                        method="predict_proba", n_jobs=jobs)[:, 1]
            fold_auc, fold_ap = [], []
            for _, va in cv.split(X_train, y_train, groups):
                fold_auc.append(float(roc_auc_score(y_train[va], oof_raw[va])))
                fold_ap.append(float(average_precision_score(y_train[va], oof_raw[va])))
            best_pipe = clone(pipe).fit(X_train, y_train)
            best_params, cvr = {}, None
        else:
            search = RandomizedSearchCV(
                pipe, spec.params, n_iter=n_iter, cv=cv,
                scoring={"roc_auc": "roc_auc", "pr_auc": "average_precision"},
                refit="roc_auc", n_jobs=jobs, random_state=SEED, error_score="raise",
            )
            search.fit(X_train, y_train, groups=groups)
            bi = search.best_index_
            cvr = search.cv_results_
            fold_auc = [float(cvr[f"split{i}_test_roc_auc"][bi]) for i in range(CV_FOLDS)]
            fold_ap = [float(cvr[f"split{i}_test_pr_auc"][bi]) for i in range(CV_FOLDS)]
            best_pipe, best_params = search.best_estimator_, search.best_params_
            # Out-of-fold predictions of the chosen configuration (grouped folds) -> calibration + threshold.
            oof_raw = cross_val_predict(clone(best_pipe), X_train, y_train, groups=groups, cv=cv,
                                        method="predict_proba", n_jobs=jobs)[:, 1]
        log.info("[%s] CV AUC %.4f +/- %.4f  params=%s", name, np.mean(fold_auc), np.std(fold_auc), best_params)

        calibrator = PlattCalibrator().fit(oof_raw, y_train)
        model = CalibratedModel(best_pipe, calibrator)
        extra = {}
        clf = best_pipe[-1]
        if spec.family == "deep":
            extra = {"epochs_trained": getattr(clf, "epochs_trained_", None),
                     "best_val_auc": getattr(clf, "best_val_auc_", None),
                     "serving_runtime": "onnxruntime", "onnx_bytes": len(getattr(clf, "onnx_bytes_", b""))}
        r = _finalise(ctx, name=name, display=spec.display, algorithm=spec.algorithm, family=spec.family,
                      explainer_kind=spec.explainer, model=model, oof=calibrator.transform(oof_raw),
                      p_raw=model.predict_proba_raw(X_test), fold_auc=fold_auc, fold_ap=fold_ap,
                      hyperparameters=_json_safe_params(best_params or {k: v for k, v in clf.get_params().items() if isinstance(v, (int, float, str, bool))}),
                      search_info={"method": "RandomizedSearchCV", "n_iter": n_iter,
                                   "cv": f"StratifiedGroupKFold({CV_FOLDS})", "refit_metric": "roc_auc",
                                   "imbalance": "class weighting"},
                      calibration={"method": "Platt scaling on out-of-fold predictions", **calibrator.params},
                      notes=spec.notes, extra=extra, t0=t0)
        if cvr is not None:
            keep_cols = [c for c in cvr if c.startswith(("param_", "mean_test", "std_test", "rank_test", "mean_fit"))]
            pd.DataFrame({c: cvr[c] for c in keep_cols}).to_csv(r["vdir"] / "cv_results.csv", index=False)
        results[name] = r

    # ---------- 2b. Stacked ensemble over the strongest base models ----------
    if len(results) >= 3 and not args.no_ensemble:
        t0 = time.time()
        ranked = sorted(results, key=lambda n: -results[n]["card"]["cv"]["roc_auc_mean"])[: args.ensemble_size]
        S_oof = np.column_stack([_logit(results[n]["oof"]) for n in ranked])
        meta = LogisticRegression(C=1.0, max_iter=1000)
        stack_oof = cross_val_predict(meta, S_oof, y_train, groups=groups, cv=cv, method="predict_proba")[:, 1]
        fold_auc, fold_ap = [], []
        for _, va in cv.split(S_oof, y_train, groups):
            fold_auc.append(float(roc_auc_score(y_train[va], stack_oof[va])))
            fold_ap.append(float(average_precision_score(y_train[va], stack_oof[va])))
        meta.fit(S_oof, y_train)
        stacked = StackedModel({n: results[n]["model"] for n in ranked}, meta)
        log.info("[ensemble] bases=%s weights=%s CV AUC %.4f", ranked, stacked.weights, np.mean(fold_auc))
        results["ensemble"] = _finalise(
            ctx, name="ensemble", display=MODEL_DISPLAY["ensemble"],
            algorithm=f"Logistic stacking of {len(ranked)} calibrated models ({', '.join(MODEL_DISPLAY[n] for n in ranked)})",
            family="ensemble", explainer_kind="permutation", model=stacked, oof=stack_oof,
            p_raw=stacked.predict_proba(X_test)[:, 1], fold_auc=fold_auc, fold_ap=fold_ap,
            hyperparameters={"bases": ranked, "meta_weights": stacked.weights,
                             "meta_intercept": float(meta.intercept_[0])},
            search_info={"method": "Stacking on out-of-fold predictions", "n_iter": 0,
                         "cv": f"StratifiedGroupKFold({CV_FOLDS})", "refit_metric": "roc_auc",
                         "imbalance": "inherited from base models"},
            calibration={"method": "Logistic meta-learner (calibrated by construction)"},
            notes=["Base models chosen by cross-validated ROC-AUC; meta-learner fitted on their out-of-fold "
                   "calibrated predictions, so the stack never sees in-sample predictions."],
            extra={"bases": ranked}, t0=t0)

    # ---------- 3. Comparison ----------
    recommended = max(results, key=lambda n: results[n]["card"]["cv"]["roc_auc_mean"])
    comparison_rows = []
    for n, r in results.items():
        c = r["card"]
        comparison_rows.append({
            "name": n, "version": r["version"], "display_name": MODEL_DISPLAY[n],
            "cv_roc_auc_mean": c["cv"]["roc_auc_mean"], "cv_roc_auc_std": c["cv"]["roc_auc_std"],
            "cv_pr_auc_mean": c["cv"]["pr_auc_mean"], "cv_pr_auc_std": c["cv"]["pr_auc_std"],
            "threshold": c["threshold"], "test": c["metrics_test"], "test_ci95": c["metrics_test_ci95"],
            "training_seconds": c["training_seconds"],
        })
    pairwise = []
    keys = list(results)
    for i, a in enumerate(keys):
        for b in keys[i + 1:]:
            pairwise.append({"model_a": a, "model_b": b, **paired_auc_test(y_test, results[a]["p"], results[b]["p"])})
    comparison = {
        "run_id": run_id,
        "selection_rule": "Highest mean cross-validated ROC-AUC (test set not used for selection)",
        "recommended": {"name": recommended, "version": results[recommended]["version"]},
        "models": comparison_rows,
        "pairwise_auc_tests": pairwise,
        "split": split_info,
    }
    write_json(shared / "comparison.json", comparison)
    log.info("Recommended model: %s", recommended)

    if not args.skip_figures:
        sf = shared / "figures"
        curves = {n: r["curves"] for n, r in results.items()}
        figures.roc_overlay(curves, {n: r["card"]["metrics_test"]["roc_auc"] for n, r in results.items()},
                            sf / "roc_overlay.png")
        figures.pr_overlay(curves, {n: r["card"]["metrics_test"]["pr_auc"] for n, r in results.items()},
                           float(y_test.mean()), sf / "pr_overlay.png")
        figures.calibration_overlay(curves, sf / "calibration_overlay.png")
        figures.calibration_overlay(curves, sf / "calibration_overlay_raw.png", key="calibration_raw",
                                    title="Calibration before Platt scaling - test set")
        figures.cv_boxplot({n: r["fold_auc"] for n, r in results.items()}, sf / "cv_auc_boxplot.png")
        figures.class_balance(eda["class_balance_3way"], sf / "class_balance.png")
        base = eda["overview"]["positive_rate"]
        figures.rate_bar(eda["by_number_inpatient"], "Readmission rate by prior-year inpatient admissions",
                         "Inpatient admissions in prior year", base, sf / "rate_by_inpatient.png")
        figures.rate_bar(eda["by_age"], "Readmission rate by age", "Age bracket", base, sf / "rate_by_age.png")
        figures.rate_bar(eda["by_a1c"], "Readmission rate by HbA1c result", "HbA1c", base, sf / "rate_by_a1c.png")
        figures.rate_bar(eda["by_discharge"][:8], "Readmission rate by discharge destination", "", base,
                         sf / "rate_by_discharge.png", use_label=True)
        figures.rate_bar(eda["by_primary_diagnosis"], "Readmission rate by primary diagnosis group", "", base,
                         sf / "rate_by_diagnosis.png", use_label=True)

    # ---------- 4. Demo examples + ICD-9 options ----------
    rec = results[recommended]
    p_rec = rec["p"]
    tiers = rec["card"]["risk_tiers"]
    order = np.argsort(p_rec)
    hi_candidates = [i for i in order[::-1][: max(5, len(order) // 50)] if y_test[i] == 1] or list(order[::-1][:5])
    lo_candidates = [i for i in order[: max(5, len(order) // 10)] if y_test[i] == 0] or list(order[:5])
    mid_mask = np.where((p_rec >= tiers["low_max"]) & (p_rec < tiers["high_min"]))[0]
    examples = []
    for key, label, pool in (
        ("high", "High-risk example", hi_candidates),
        ("medium", "Medium-risk example", list(mid_mask) or list(order[len(order) // 2: len(order) // 2 + 5])),
        ("low", "Low-risk example", lo_candidates),
    ):
        idx = int(rng.choice(pool))
        payload = _payload_from_raw(test_df.iloc[idx])
        payload["patient_ref"] = f"DEMO-{key.upper()}-{int(test_df.iloc[idx]['encounter_id']) % 100000:05d}"
        examples.append({"key": key, "label": label, "expected_tier": key,
                         "observed_outcome": "readmitted <30d" if y_test[idx] == 1 else "not readmitted <30d",
                         "payload": payload})
    write_json(shared / "examples.json", examples)

    desc = json.loads((RESOURCES_DIR / "icd9_categories.json").read_text())
    codes = pd.concat([clean["diag_1"], clean["diag_2"], clean["diag_3"]]).dropna().astype(str)
    vc = codes.value_counts().head(300)
    options = []
    for code, n in vc.items():
        cat = code.split(".")[0]
        sub = code[:5] if code.startswith("250.") else None
        options.append({"code": code, "category": cat, "group": icd9_group(code), "count": int(n),
                        "description": desc.get(code) or (desc.get(sub) if sub else None) or desc.get(cat)
                        or "ICD-9 category " + cat})
    write_json(shared / "icd9_options.json", options)
    spec_counts = clean["medical_specialty"].dropna().value_counts()
    write_json(shared / "specialties.json", sorted(spec_counts[spec_counts >= 50].index.astype(str).tolist()))

    # Batch template sample (first 50 test rows, API column names).
    sample_rows = [_payload_from_raw(test_df.iloc[i]) for i in range(min(50, len(test_df)))]
    for i, r in enumerate(sample_rows):
        r["patient_ref"] = f"BATCH-{i + 1:04d}"
    pd.DataFrame(sample_rows)[["patient_ref", *RAW_INPUT_COLUMNS]].to_csv(shared / "batch_example_50.csv", index=False)

    manifest = update_manifest(
        [{"name": n, "version": r["version"], "run_id": run_id, "display_name": MODEL_DISPLAY[n],
          "cv_roc_auc_mean": r["card"]["cv"]["roc_auc_mean"], "test_roc_auc": r["card"]["metrics_test"]["roc_auc"]}
         for n, r in results.items()],
        {"name": recommended, "version": results[recommended]["version"]},
        registry,
    )
    log.info("Done in %.1f min", (time.time() - t_start) / 60)
    return {"comparison": comparison, "manifest": manifest}


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Train LR / RF / GB readmission models")
    ap.add_argument("--models", default=",".join(ALL_MODELS),
                    help="comma list from: " + ",".join(ALL_MODELS))
    ap.add_argument("--ensemble-size", type=int, default=4, help="base models in the stacked ensemble")
    ap.add_argument("--no-ensemble", action="store_true")
    ap.add_argument("--n-iter-scale", type=float, default=1.0, help="multiply each model's search budget")
    ap.add_argument("--threshold-strategy", default="youden", help="youden | f1 | recall:0.7 | topk:0.2")
    ap.add_argument("--n-jobs", type=int, default=-1)
    ap.add_argument("--bootstrap", type=int, default=1000)
    ap.add_argument("--sample", type=int, default=None, help="train on N sampled patients (smoke tests)")
    ap.add_argument("--registry", default=str(REGISTRY_DIR))
    ap.add_argument("--data", default=str(RAW_CSV))
    ap.add_argument("--skip-figures", action="store_true")
    ap.add_argument("--quick", action="store_true", help="tiny sample + small search, for smoke tests")
    args = ap.parse_args(argv)
    if args.quick:
        args.sample = args.sample or 6000
        args.n_iter_scale = min(args.n_iter_scale, 0.15)
        args.bootstrap = min(args.bootstrap, 100)
    return args


def main(argv: list[str] | None = None) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s | %(message)s",
                        stream=sys.stdout)
    run(parse_args(argv))


if __name__ == "__main__":
    main()
