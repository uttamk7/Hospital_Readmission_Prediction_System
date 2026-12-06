"""Generate docs/RESULTS.md from registry artefacts (numbers are never typed by hand).

    python -m readmission_ml.report [--out ../docs/RESULTS.md]
"""

from __future__ import annotations

import argparse
from pathlib import Path

from .config import BACKEND_DIR, MODEL_DISPLAY, REGISTRY_DIR
from .registry import read_json, read_manifest


def _f(x, d=3):
    return "–" if x is None else f"{x:.{d}f}"


def _ci(v, d=3):
    return f"[{v[0]:.{d}f}, {v[1]:.{d}f}]" if v else ""


def _pct(x, d=1):
    return "–" if x is None else f"{x * 100:.{d}f}%"


def build(registry: Path, fig_prefix: str) -> str:
    sh = registry / "_shared"
    comp = read_json(sh / "comparison.json")
    cohort = read_json(sh / "cohort.json")
    split = read_json(sh / "split.json")
    eda = read_json(sh / "eda_summary.json")
    manifest = read_manifest(registry)
    rec = comp["recommended"]
    L: list[str] = []
    a = L.append

    a("# Results — 30-day readmission prediction\n")
    a(f"_Generated from the model registry (run `{comp['run_id']}`) by `python -m readmission_ml.report`. "
      "Do not edit by hand; re-run after training._\n")

    a("## 1. Data and cohort\n")
    a("| Item | Value |\n|---|---|")
    a(f"| Raw encounters / patients | {cohort['raw_encounters']:,} / {cohort['raw_patients']:,} |")
    a(f"| Removed: expired or hospice discharge | {cohort['removed_expired_or_hospice']:,} |")
    a(f"| Removed: invalid gender | {cohort['removed_invalid_gender']:,} |")
    a(f"| Final encounters / patients | {cohort['final_encounters']:,} / {cohort['final_patients']:,} |")
    a(f"| 30-day readmission rate (positive class) | {_pct(cohort['positive_rate'], 2)} ({cohort['positives']:,}) |")
    a(f"| Train / test encounters (patient-grouped split) | {split['n_train']:,} / {split['n_test']:,} |")
    a(f"| Train / test patients (overlap) | {split['train_patients']:,} / {split['test_patients']:,} ({split['patient_overlap']}) |")
    a(f"| Positive rate train / test | {_pct(split['positive_rate_train'], 2)} / {_pct(split['positive_rate_test'], 2)} |\n")

    a("## 2. Cross-validation (5-fold StratifiedGroupKFold on the training split)\n")
    a("| Model | ROC-AUC (mean ± sd) | PR-AUC (mean ± sd) | Search budget | Train time (s) |\n|---|---|---|---|---|")
    for m in comp["models"]:
        card = read_json(registry / m["name"] / m["version"] / "model_card.json")
        a(f"| {m['display_name']} | {m['cv_roc_auc_mean']:.4f} ± {m['cv_roc_auc_std']:.4f} | "
          f"{m['cv_pr_auc_mean']:.4f} ± {m['cv_pr_auc_std']:.4f} | {card['search']['n_iter']} candidates | "
          f"{m['training_seconds']:.0f} |")
    a(f"\nSelection rule: {comp['selection_rule']}. **Selected: {MODEL_DISPLAY[rec['name']]} ({rec['version']})**.\n")

    a("## 3. Held-out test set (calibrated probabilities, 95% bootstrap CI)\n")
    a("| Model | ROC-AUC | PR-AUC | Brier | Threshold | Recall | Specificity | Precision | F1 | Flagged | Lift@10% |")
    a("|---|---|---|---|---|---|---|---|---|---|---|")
    for m in comp["models"]:
        t, ci = m["test"], m["test_ci95"]
        a(f"| {m['display_name']} | {t['roc_auc']:.3f} {_ci(ci['roc_auc'])} | {t['pr_auc']:.3f} {_ci(ci['pr_auc'])} | "
          f"{t['brier']:.4f} | {m['threshold']:.3f} | {t['recall']:.3f} {_ci(ci['recall'])} | "
          f"{t['specificity']:.3f} | {t['precision']:.3f} | {t['f1']:.3f} | {_pct(t['flagged_rate'])} | "
          f"{t['lift_top_decile']:.2f}× |")
    a(f"\nBase rate on the test set: {_pct(split['positive_rate_test'], 2)} (PR-AUC of a random model). "
      "Brier score before calibration (class-weighted models): " +
      ", ".join(f"{m['display_name']} {m['test']['brier_uncalibrated']:.3f}" for m in comp["models"]) + ".\n")

    a("### Pairwise comparison (paired bootstrap of ROC-AUC difference, 1,000 resamples)\n")
    a("| Model A | Model B | AUC(A) − AUC(B) | 95% CI | p-value | Significant |\n|---|---|---|---|---|---|")
    for p in comp["pairwise_auc_tests"]:
        a(f"| {MODEL_DISPLAY[p['model_a']]} | {MODEL_DISPLAY[p['model_b']]} | {p['auc_diff']:+.4f} | "
          f"{_ci(p['ci95'], 4)} | {p['p_value']:.3f} | {'yes' if p['significant_at_0_05'] else 'no'} |")

    a("\n## 4. Operating point and risk tiers\n")
    for m in comp["models"]:
        card = read_json(registry / m["name"] / m["version"] / "model_card.json")
        rt = card["risk_tiers"]
        a(f"- **{m['display_name']}**: threshold {card['threshold']:.3f} ({card['threshold_rationale']}); "
          f"tiers — low: {rt['low']}; medium: {rt['medium']}; high: {rt['high']}.")

    a("\n## 5. Hyper-parameters selected\n")
    for m in comp["models"]:
        card = read_json(registry / m["name"] / m["version"] / "model_card.json")
        hp = ", ".join(f"`{k}={(round(v, 5) if isinstance(v, float) else v)}`" for k, v in card["hyperparameters"].items())
        a(f"- **{m['display_name']}** ({card['algorithm']}): {hp}")

    a("\n## 6. Explainability — top global drivers (mean |SHAP|)\n")
    a("| Rank | " + " | ".join(MODEL_DISPLAY[m["name"]] for m in comp["models"]) + " |")
    a("|---|" + "---|" * len(comp["models"]))
    imps = [read_json(registry / m["name"] / m["version"] / "shap_global.json")["importance"] for m in comp["models"]]
    for i in range(10):
        a(f"| {i + 1} | " + " | ".join(imp[i]["label"] if i < len(imp) else "" for imp in imps) + " |")
    lr = next((m for m in comp["models"] if m["name"] == "logreg"), None)
    if lr:
        ors = read_json(registry / "logreg" / lr["version"] / "shap_global.json").get("odds_ratios", [])[:12]
        if ors:
            a("\n**Logistic regression — largest coefficients (odds ratios)**\n")
            a("| Term | Odds ratio | Interpretation |\n|---|---|---|")
            for o in ors:
                a(f"| {o['term']} | {o['odds_ratio']:.3f} | {o['kind']} |")

    a("\n## 7. Fairness audit (selected model, test set, at the operating threshold)\n")
    fair = read_json(registry / rec["name"] / rec["version"] / "fairness.json")
    for attr, block in fair["attributes"].items():
        a(f"\n**{attr.replace('_', ' ').title()}** — equal-opportunity (recall) gap {_f(block['equal_opportunity_gap'])}, "
          f"FPR gap {_f(block['fpr_gap'])}, AUC gap {_f(block['auc_gap'])} (groups with n ≥ {fair['min_reliable_group_size']}).\n")
        a("| Group | n | Base rate | ROC-AUC | Recall | FPR | Precision | Flagged |\n|---|---|---|---|---|---|---|---|")
        for g in block["groups"]:
            flag = "" if g["reliable"] else " *"
            a(f"| {g['group']}{flag} | {g['n']:,} | {_pct(g['base_rate'])} | {_f(g['roc_auc'])} | {_f(g['recall'])} | "
              f"{_f(g['fpr'])} | {_f(g['precision'])} | {_pct(g['flagged_rate'])} |")
    a("\n\\* fewer than 100 encounters: unreliable, excluded from gap calculations.\n")

    exp_path = sh / "experiments.json"
    if exp_path.exists():
        exp = read_json(exp_path)
        a(f"## 8. Supplementary experiments ({exp['cv']})\n")
        a("| ID | Model | Variant | n | ROC-AUC | PR-AUC | Recall@0.5 | Precision@0.5 | Flagged@0.5 |")
        a("|---|---|---|---|---|---|---|---|---|")
        for r in exp["results"]:
            a(f"| {r['experiment']} | {MODEL_DISPLAY[r['model']]} | {r['variant']} | {r['n_rows']:,} | "
              f"{r['roc_auc']['mean']:.4f} ± {r['roc_auc']['std']:.4f} | {r['pr_auc']['mean']:.4f} | "
              f"{r['recall_at_0_5']['mean']:.3f} | {r['precision_at_0_5']['mean']:.3f} | "
              f"{_pct(r['flagged_at_0_5']['mean'])} |")
        a(f"\n_{exp['threshold_note']}._\n")

    a("## 9. Exploratory findings used in the report\n")
    a("| Group | Readmission rate | n |\n|---|---|---|")
    for key, title in (("by_number_inpatient", "Prior-year inpatient admissions"), ("by_a1c", "HbA1c"),
                       ("by_age", "Age")):
        for r in eda[key]:
            a(f"| {title}: {r['label']} | {_pct(r['readmit_rate'])} | {r['n']:,} |")

    a("\n## 10. Figures\n")
    for name in sorted((sh / "figures").glob("*.png")):
        a(f"- `{fig_prefix}/_shared/figures/{name.name}`")
    for v in manifest["versions"]:
        figdir = registry / v["name"] / v["version"] / "figures"
        if figdir.exists():
            for name in sorted(figdir.glob("*.png")):
                a(f"- `{fig_prefix}/{v['name']}/{v['version']}/figures/{name.name}`")
    a("")
    return "\n".join(L)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--registry", default=str(REGISTRY_DIR))
    ap.add_argument("--out", default=str(BACKEND_DIR.parent / "docs" / "RESULTS.md"))
    args = ap.parse_args(argv)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(build(Path(args.registry), "backend/models/registry"))
    print(f"Wrote {out}")


if __name__ == "__main__":
    main()
