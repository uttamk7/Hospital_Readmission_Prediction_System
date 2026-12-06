"""Behavioural tests of the trained pipeline (fixture registry)."""

import numpy as np
import pandas as pd
import pytest

from readmission_ml.features import RAW_INPUT_COLUMNS
from readmission_ml.ingest import load_raw
from readmission_ml.registry import load_model, read_json, read_manifest
from tests.conftest import SAMPLE_CSV


@pytest.fixture(scope="module")
def manifest(registry_dir):
    return read_manifest(registry_dir)


@pytest.fixture(scope="module")
def rows():
    from readmission_ml.clean import apply_cohort_rules

    raw = apply_cohort_rules(load_raw(SAMPLE_CSV))
    return raw[RAW_INPUT_COLUMNS].sample(n=300, random_state=1).reset_index(drop=True)


ALL = {"logreg", "random_forest", "grad_boost", "xgboost", "catboost", "mlp", "ft_transformer", "ensemble"}


def test_registry_contains_every_model(manifest, registry_dir):
    names = {v["name"] for v in manifest["versions"]}
    assert names == ALL
    assert manifest["recommended"]["name"] in names
    for v in manifest["versions"]:
        vdir = registry_dir / v["name"] / v["version"]
        for f in ("model.joblib", "model_card.json", "curves.json", "thresholds.json", "shap_global.json",
                  "fairness.json", "background.parquet"):
            assert (vdir / f).exists(), f


def test_no_patient_leakage(registry_dir):
    split = read_json(registry_dir / "_shared" / "split.json")
    assert split["patient_overlap"] == 0
    assert split["n_train"] > split["n_test"] > 0


def test_model_card_governance(manifest, registry_dir):
    v = manifest["versions"][0]
    card = read_json(registry_dir / v["name"] / v["version"] / "model_card.json")
    for key in ("intended_use", "limitations", "threshold", "risk_tiers", "metrics_test", "metrics_test_ci95",
                "cv", "calibration", "hyperparameters", "dataset"):
        assert key in card
    assert card["risk_tiers"]["low_max"] < card["risk_tiers"]["high_min"]
    assert 0 < card["threshold"] < 1


def test_models_beat_chance(manifest, registry_dir):
    for v in manifest["versions"]:
        card = read_json(registry_dir / v["name"] / v["version"] / "model_card.json")
        assert card["metrics_test"]["roc_auc"] > 0.55, v["name"]


@pytest.mark.parametrize("name", sorted(ALL))
def test_probabilities_valid_and_calibrated_scale(name, manifest, registry_dir, rows):
    version = next(v["version"] for v in manifest["versions"] if v["name"] == name)
    model = load_model(name, version, registry_dir)
    p = model.predict_proba(rows)[:, 1]
    assert np.all((p > 0) & (p < 1))
    # Calibrated to the ~11% base rate, not inflated by class weighting.
    assert 0.03 < p.mean() < 0.3


def test_prior_admissions_raise_risk(manifest, registry_dir, rows):
    """Directional expectation: more prior inpatient admissions should not lower average risk."""
    rec = manifest["recommended"]
    model = load_model(rec["name"], rec["version"], registry_dir)
    low = rows.assign(number_inpatient=0)
    high = rows.assign(number_inpatient=5)
    assert model.predict_proba(high)[:, 1].mean() > model.predict_proba(low)[:, 1].mean()


def test_pipeline_handles_unseen_categories(manifest, registry_dir, rows):
    rec = manifest["recommended"]
    model = load_model(rec["name"], rec["version"], registry_dir)
    odd = rows.head(5).assign(medical_specialty="Astrology", diag_1="V99")
    p = model.predict_proba(pd.DataFrame(odd))[:, 1]
    assert np.isfinite(p).all()


def test_deep_models_serve_without_torch(manifest, registry_dir):
    """Neural nets are stored as ONNX graphs; scoring must not import torch."""
    import subprocess
    import sys

    version = next(v["version"] for v in manifest["versions"] if v["name"] == "mlp")
    code = (
        "import sys\n"
        "class Block:\n"
        "    def find_spec(self, name, path=None, target=None):\n"
        "        if name == 'torch' or name.startswith('torch.'):\n"
        "            raise ImportError('torch is blocked in this test')\n"
        "sys.meta_path.insert(0, Block())\n"
        "import joblib, pandas as pd\n"
        f"m = joblib.load(r'{registry_dir}/mlp/{version}/model.joblib')\n"
        f"X = pd.read_parquet(r'{registry_dir}/mlp/{version}/background.parquet').head(5)\n"
        "print(m.predict_proba(X)[:, 1].round(4).tolist())\n"
        "assert 'torch' not in sys.modules\n"
    )
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr[-800:]


def test_history_features_raise_risk(manifest, registry_dir, rows):
    rec = manifest["recommended"]
    model = load_model(rec["name"], rec["version"], registry_dir)
    none = rows.assign(prior_encounters=0, prior_readmissions_30d=0, prior_readmissions_any=0)
    some = rows.assign(prior_encounters=3, prior_readmissions_30d=2, prior_readmissions_any=3)
    assert model.predict_proba(some)[:, 1].mean() > model.predict_proba(none)[:, 1].mean()


def test_permutation_explanations_are_additive(manifest, registry_dir, rows):
    from readmission_ml.explain import PermutationExplainer

    version = next(v["version"] for v in manifest["versions"] if v["name"] == "ensemble")
    model = load_model("ensemble", version, registry_dir)
    exp = PermutationExplainer(model, rows.head(24), n_background=24, n_perm=4)
    phi, _ = exp.aggregated(rows.iloc[[30]])
    from readmission_ml.features import engineer

    p_x = model.predict_proba_features(engineer(rows.iloc[[30]]))[0]
    p_bg = model.predict_proba_features(exp.bg).mean()
    assert phi.sum() == pytest.approx(p_x - p_bg, abs=1e-6)
