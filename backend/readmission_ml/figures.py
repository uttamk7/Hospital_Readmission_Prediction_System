"""Report-quality figures (PNG, 200 dpi) generated during training."""

from __future__ import annotations

from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

from .config import MODEL_DISPLAY  # noqa: E402

COLORS = {"logreg": "#4f6db8", "random_forest": "#0f8a7e", "grad_boost": "#c2652a", "xgboost": "#8a5cb8",
          "catboost": "#b8892a", "mlp": "#3a9a4f", "ft_transformer": "#b84a6e", "ensemble": "#222222"}
DPI = 200


def _save(fig, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.tight_layout()
    fig.savefig(path, dpi=DPI, bbox_inches="tight")
    plt.close(fig)


def roc_overlay(curves: dict[str, dict], aucs: dict[str, float], path: Path) -> None:
    fig, ax = plt.subplots(figsize=(6, 5.5))
    for name, c in curves.items():
        ax.plot([p["fpr"] for p in c["roc"]], [p["tpr"] for p in c["roc"]], color=COLORS.get(name),
                lw=2, label=f"{MODEL_DISPLAY[name]} (AUC = {aucs[name]:.3f})")
    ax.plot([0, 1], [0, 1], ls="--", color="grey", lw=1, label="Chance")
    ax.set(xlabel="False positive rate (1 - specificity)", ylabel="True positive rate (sensitivity)",
           title="ROC curves - held-out test set", xlim=(0, 1), ylim=(0, 1.01))
    ax.legend(loc="lower right", frameon=False)
    ax.grid(alpha=0.25)
    _save(fig, path)


def pr_overlay(curves: dict[str, dict], aps: dict[str, float], base_rate: float, path: Path) -> None:
    fig, ax = plt.subplots(figsize=(6, 5.5))
    for name, c in curves.items():
        ax.plot([p["recall"] for p in c["pr"]], [p["precision"] for p in c["pr"]], color=COLORS.get(name),
                lw=2, label=f"{MODEL_DISPLAY[name]} (AP = {aps[name]:.3f})")
    ax.axhline(base_rate, ls="--", color="grey", lw=1, label=f"Base rate ({base_rate:.3f})")
    ax.set(xlabel="Recall", ylabel="Precision", title="Precision-Recall curves - held-out test set",
           xlim=(0, 1), ylim=(0, 1))
    ax.legend(loc="upper right", frameon=False)
    ax.grid(alpha=0.25)
    _save(fig, path)


def calibration_overlay(curves: dict[str, dict], path: Path, key: str = "calibration", title: str | None = None) -> None:
    fig, ax = plt.subplots(figsize=(6, 5.5))
    mx = 0.0
    for name, c in curves.items():
        xs = [p["mean_predicted"] for p in c[key]]
        ys = [p["observed_rate"] for p in c[key]]
        mx = max(mx, max(xs + ys))
        ax.plot(xs, ys, marker="o", color=COLORS.get(name), lw=2, label=MODEL_DISPLAY[name])
    lim = min(1.0, mx * 1.1 + 0.02)
    ax.plot([0, lim], [0, lim], ls="--", color="grey", lw=1, label="Perfect calibration")
    ax.set(xlabel="Mean predicted probability", ylabel="Observed readmission rate",
           title=title or "Calibration (reliability) - test set", xlim=(0, lim), ylim=(0, lim))
    ax.legend(frameon=False)
    ax.grid(alpha=0.25)
    _save(fig, path)


def calibration_before_after(curve: dict, name: str, path: Path) -> None:
    fig, ax = plt.subplots(figsize=(6, 5.5))
    mx = 0.0
    for key, style, label in (("calibration_raw", "--", "Before calibration"), ("calibration", "-", "After Platt calibration")):
        xs = [p["mean_predicted"] for p in curve[key]]
        ys = [p["observed_rate"] for p in curve[key]]
        mx = max(mx, max(xs + ys))
        ax.plot(xs, ys, ls=style, marker="o", color=COLORS.get(name), lw=2, label=label)
    lim = min(1.0, mx * 1.05 + 0.02)
    ax.plot([0, lim], [0, lim], ls=":", color="grey", lw=1, label="Perfect calibration")
    ax.set(xlabel="Mean predicted probability", ylabel="Observed readmission rate",
           title=f"{MODEL_DISPLAY[name]} - calibration", xlim=(0, lim), ylim=(0, lim))
    ax.legend(frameon=False)
    ax.grid(alpha=0.25)
    _save(fig, path)


def confusion_matrix_plot(m: dict, name: str, path: Path) -> None:
    cm = np.array([[m["tn"], m["fp"]], [m["fn"], m["tp"]]])
    fig, ax = plt.subplots(figsize=(4.8, 4.2))
    ax.imshow(cm, cmap="Blues")
    for (i, j), v in np.ndenumerate(cm):
        ax.text(j, i, f"{v:,}", ha="center", va="center", fontsize=13,
                color="white" if v > cm.max() / 2 else "black")
    ax.set_xticks([0, 1], ["Predicted: no", "Predicted: yes"])
    ax.set_yticks([0, 1], ["Actual: no", "Actual: yes"])
    ax.set_title(f"{MODEL_DISPLAY[name]} @ threshold {m['threshold']:.3f}")
    _save(fig, path)


def threshold_tradeoff(rows: list[dict], chosen: float, name: str, path: Path) -> None:
    t = [r["threshold"] for r in rows]
    fig, ax = plt.subplots(figsize=(6.5, 4.5))
    ax.plot(t, [r["recall"] for r in rows], lw=2, label="Recall (sensitivity)")
    ax.plot(t, [r["precision"] for r in rows], lw=2, label="Precision (PPV)")
    ax.plot(t, [r["specificity"] for r in rows], lw=2, label="Specificity")
    ax.plot(t, [r["flagged_rate"] for r in rows], lw=1.5, ls="--", label="Share of patients flagged")
    ax.axvline(chosen, color="black", lw=1, ls=":", label=f"Chosen threshold ({chosen:.3f})")
    ax.set(xlabel="Decision threshold (calibrated probability)", ylabel="Value",
           title=f"{MODEL_DISPLAY[name]} - threshold trade-off", xlim=(0, 0.6), ylim=(0, 1))
    ax.legend(frameon=False, fontsize=8)
    ax.grid(alpha=0.25)
    _save(fig, path)


def shap_bar(global_imp: list[dict], name: str, units: str, path: Path, top: int = 15) -> None:
    items = global_imp[:top][::-1]
    fig, ax = plt.subplots(figsize=(7, 0.38 * len(items) + 1.2))
    ax.barh([i["label"] for i in items], [i["mean_abs_shap"] for i in items], color=COLORS.get(name))
    ax.set(xlabel=f"Mean |SHAP value| ({units})", title=f"{MODEL_DISPLAY[name]} - global feature importance")
    ax.grid(axis="x", alpha=0.25)
    _save(fig, path)


def shap_beeswarm(sv: np.ndarray, Z: np.ndarray, names: list[str], name: str, path: Path, top: int = 20) -> None:
    import shap

    plt.figure()
    shap.summary_plot(sv, Z, feature_names=names, max_display=top, show=False, plot_size=(8, 0.35 * top + 1.5))
    fig = plt.gcf()
    fig.suptitle(f"{MODEL_DISPLAY[name]} - SHAP summary (test sample)", y=1.0)
    _save(fig, path)


def cv_boxplot(fold_scores: dict[str, list[float]], path: Path) -> None:
    names = sorted(fold_scores, key=lambda n: -sum(fold_scores[n]) / len(fold_scores[n]))
    fig, ax = plt.subplots(figsize=(max(6, 1.0 * len(names) + 1.5), 4.6))
    bp = ax.boxplot([fold_scores[n] for n in names], patch_artist=True, widths=0.5)
    ax.set_xticks(range(1, len(names) + 1), [MODEL_DISPLAY[n] for n in names],
                  rotation=30 if len(names) > 4 else 0, ha="right" if len(names) > 4 else "center")
    for patch, n in zip(bp["boxes"], names, strict=True):
        patch.set_facecolor(COLORS.get(n))
        patch.set_alpha(0.6)
    ax.set(ylabel="ROC-AUC", title="5-fold grouped cross-validation ROC-AUC (best configuration)")
    ax.grid(axis="y", alpha=0.25)
    _save(fig, path)


def rate_bar(rows: list[dict], title: str, xlabel: str, base_rate: float, path: Path, use_label: bool = False) -> None:
    fig, ax = plt.subplots(figsize=(7, 4.2))
    xs = [(r["label"] if use_label else r["group"]) for r in rows]
    ax.bar(xs, [r["readmit_rate"] for r in rows], color="#0f766e")
    ax.axhline(base_rate, ls="--", color="grey", lw=1, label=f"Overall rate ({base_rate:.1%})")
    ax.set(title=title, xlabel=xlabel, ylabel="30-day readmission rate")
    ax.yaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0))
    ax.legend(frameon=False)
    plt.setp(ax.get_xticklabels(), rotation=30 if use_label else 0, ha="right" if use_label else "center")
    ax.grid(axis="y", alpha=0.25)
    _save(fig, path)


def class_balance(rows: list[dict], path: Path) -> None:
    fig, ax = plt.subplots(figsize=(5.5, 4))
    ax.bar([r["label"] for r in rows], [r["n"] for r in rows], color=["#64748b", "#0891b2", "#dc2626"][: len(rows)])
    for i, r in enumerate(rows):
        ax.text(i, r["n"], f"{r['n']:,}\n({r['rate']:.1%})", ha="center", va="bottom", fontsize=9)
    ax.set(title="Readmission outcome (raw data)", ylabel="Encounters")
    ax.set_ylim(0, max(r["n"] for r in rows) * 1.2)
    _save(fig, path)


def fairness_bar(attr_report: dict, attr: str, overall_recall: float, name: str, path: Path) -> None:
    groups = [g for g in attr_report["groups"] if g["reliable"]]
    fig, ax = plt.subplots(figsize=(6.5, 4))
    ax.bar([g["group"] for g in groups], [g["recall"] for g in groups], color=COLORS.get(name))
    ax.axhline(overall_recall, ls="--", color="grey", lw=1, label=f"Overall recall ({overall_recall:.2f})")
    ax.set(title=f"Recall by {attr.replace('_', ' ')} - {MODEL_DISPLAY[name]}", ylabel="Recall (TPR)", ylim=(0, 1))
    ax.legend(frameon=False)
    ax.grid(axis="y", alpha=0.25)
    _save(fig, path)
