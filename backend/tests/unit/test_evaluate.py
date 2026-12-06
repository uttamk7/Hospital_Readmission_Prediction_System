import numpy as np
import pytest
from sklearn.metrics import roc_auc_score

from readmission_ml.calibration import CalibratedModel, PlattCalibrator
from readmission_ml.evaluate import (
    binary_metrics,
    bootstrap_ci,
    calibration_points,
    choose_threshold,
    paired_auc_test,
    threshold_metrics,
    threshold_table,
)
from readmission_ml.recommend import recommend


def test_threshold_metrics_known_values():
    y = np.array([1, 1, 0, 0, 0])
    p = np.array([0.9, 0.2, 0.8, 0.1, 0.1])
    m = threshold_metrics(y, p, 0.5)
    assert (m["tp"], m["fp"], m["tn"], m["fn"]) == (1, 1, 2, 1)
    assert m["recall"] == pytest.approx(0.5)
    assert m["precision"] == pytest.approx(0.5)
    assert m["specificity"] == pytest.approx(2 / 3)
    assert m["flagged_rate"] == pytest.approx(0.4)


@pytest.fixture(scope="module")
def synthetic():
    rng = np.random.default_rng(0)
    y = rng.binomial(1, 0.12, 4000)
    p = np.clip(0.12 + 0.15 * (y - 0.12) + rng.normal(0, 0.08, 4000), 0.001, 0.999)
    return y, p


def test_binary_metrics_and_ci(synthetic):
    y, p = synthetic
    m = binary_metrics(y, p, 0.15)
    ci = bootstrap_ci(y, p, 0.15, n_boot=60)
    assert 0.5 < m["roc_auc"] < 1
    lo, hi = ci["roc_auc"]
    assert lo <= m["roc_auc"] <= hi
    assert m["lift_top_decile"] > 1


def test_threshold_strategies(synthetic):
    y, p = synthetic
    t_y, _ = choose_threshold(y, p, "youden")
    t_r, _ = choose_threshold(y, p, "recall:0.8")
    t_k, _ = choose_threshold(y, p, "topk:0.2")
    assert 0 < t_y < 1
    assert threshold_metrics(y, p, t_r)["recall"] >= 0.8
    assert threshold_metrics(y, p, t_k)["flagged_rate"] == pytest.approx(0.2, abs=0.01)
    with pytest.raises(ValueError):
        choose_threshold(y, p, "nope")


def test_curves(synthetic):
    y, p = synthetic
    cal = calibration_points(y, p)
    assert sum(c["count"] for c in cal) == len(y)
    table = threshold_table(y, p)
    assert len(table) == 99
    recalls = [r["recall"] for r in table]
    assert all(a >= b for a, b in zip(recalls, recalls[1:], strict=False))  # monotone non-increasing


def test_paired_auc_test(synthetic):
    y, p = synthetic
    noisy = np.clip(p + np.random.default_rng(1).normal(0, 0.2, len(p)), 0, 1)
    res = paired_auc_test(y, p, noisy, n_boot=100)
    assert res["auc_diff"] > 0
    assert res["ci95"][0] <= res["auc_diff"] <= res["ci95"][1]


def test_platt_preserves_ranking(synthetic):
    y, p = synthetic
    inflated = np.clip(p * 3, 0, 0.999)  # mimic class-weighted over-estimation
    cal = PlattCalibrator().fit(inflated, y)
    q = cal.transform(inflated)
    assert roc_auc_score(y, q) == pytest.approx(roc_auc_score(y, inflated), abs=1e-9)
    assert abs(q.mean() - y.mean()) < abs(inflated.mean() - y.mean())

    class Dummy:
        def predict_proba(self, X):
            return np.column_stack([1 - X, X])

    model = CalibratedModel(Dummy(), cal)
    out = model.predict_proba(inflated[:10])
    assert out.shape == (10, 2)
    assert np.allclose(out.sum(axis=1), 1)


def test_recommendations():
    high = recommend("high", [{"feature": "number_inpatient", "contribution": 0.3}],
                     {"number_inpatient": 3, "A1Cresult": ">8", "change": "No", "discharge_disposition_id": 1,
                      "age": "[80-90)", "num_medications": 30})
    codes = {r["code"] for r in high}
    assert {"TCM", "CASEMGR", "A1C", "HOME", "MEDREC"} <= codes
    low = recommend("low", [], {"A1Cresult": "Norm", "discharge_disposition_id": 1, "age": "[30-40)"})
    assert [r["code"] for r in low] == ["STD"]
