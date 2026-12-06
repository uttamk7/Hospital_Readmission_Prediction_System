import io

import pandas as pd
import pytest

from readmission_ml.clean import apply_cohort_rules
from readmission_ml.features import RAW_INPUT_COLUMNS
from readmission_ml.ingest import load_raw
from readmission_ml.registry import load_model, read_manifest
from tests.conftest import SAMPLE_CSV


def test_predict_returns_explained_result(client, clinician_h, encounter):
    r = client.post("/api/v1/predict", json=encounter, headers=clinician_h)
    assert r.status_code == 200, r.text
    body = r.json()
    assert 0 < body["probability"] < 1
    assert body["risk_tier"] in {"low", "medium", "high"}
    assert body["id"] > 0
    assert body["patient_ref"] == encounter["patient_ref"]
    assert 1 <= len(body["drivers"]) <= 6
    d = body["drivers"][0]
    assert {"feature", "label", "value", "contribution", "direction"} <= set(d)
    assert body["recommendations"]
    assert body["model"]["name"] in {"logreg", "random_forest", "grad_boost", "xgboost", "catboost", "mlp", "ft_transformer", "ensemble"}
    assert body["relative_risk"] == pytest.approx(body["probability"] / body["base_rate"], rel=1e-2)


def test_tier_consistent_with_thresholds(client, clinician_h, encounter):
    body = client.post("/api/v1/predict", json=encounter, headers=clinician_h).json()
    p = body["probability"]
    if p >= body["high_risk_min"]:
        assert body["risk_tier"] == "high"
    elif p >= body["threshold"]:
        assert body["risk_tier"] == "medium"
    else:
        assert body["risk_tier"] == "low"


def test_train_serve_parity(client, clinician_h, registry_dir):
    """The API must return exactly what the saved pipeline predicts for the same raw row."""
    raw = apply_cohort_rules(load_raw(SAMPLE_CSV))
    row = raw.iloc[10]
    payload = {c: (None if pd.isna(row[c]) else (row[c].item() if hasattr(row[c], "item") else row[c]))
               for c in RAW_INPUT_COLUMNS}
    api_payload = {k: ("?" if v is None and k.startswith("diag_") else ("Missing" if v is None else v))
                   for k, v in payload.items()}
    r = client.post("/api/v1/predict", json=api_payload, headers=clinician_h)
    assert r.status_code == 200, r.text
    active = client.get("/api/v1/health").json()["model"]
    version = next(v["version"] for v in read_manifest(registry_dir)["versions"] if v["name"] == active["name"])
    model = load_model(active["name"], version, registry_dir)
    direct = float(model.predict_proba(pd.DataFrame([payload], columns=RAW_INPUT_COLUMNS))[0, 1])
    assert r.json()["probability"] == pytest.approx(direct, abs=1e-4)


@pytest.mark.parametrize(
    "change,field",
    [
        ({"time_in_hospital": 0}, "time_in_hospital"),
        ({"discharge_disposition_id": 11}, "discharge_disposition_id"),
        ({"diag_1": "not-a-code"}, "diag_1"),
        ({"age": "[100-110)"}, "age"),
        ({"insulin": "Sometimes"}, "insulin"),
        ({"patient_ref": "John Smith"}, "patient_ref"),
        ({"prior_encounters": -1}, "prior_encounters"),
    ],
)
def test_validation_errors(client, clinician_h, encounter, change, field):
    r = client.post("/api/v1/predict", json={**encounter, **change}, headers=clinician_h)
    assert r.status_code == 422
    locs = [e["loc"][-1] for e in r.json()["detail"]]
    assert field in locs


def test_analyst_cannot_score(client, analyst_h, encounter):
    assert client.post("/api/v1/predict", json=encounter, headers=analyst_h).status_code == 403


def test_hyphenated_medication_alias(client, clinician_h, encounter):
    r = client.post("/api/v1/predict", json={**encounter, "glyburide-metformin": "Steady"}, headers=clinician_h)
    assert r.status_code == 200
    detail = client.get(f"/api/v1/predictions/{r.json()['id']}", headers=clinician_h).json()
    assert detail["input"]["glyburide-metformin"] == "Steady"


def test_what_if(client, analyst_h, encounter):
    r = client.post("/api/v1/predict/what-if", headers=analyst_h,
                    json={"base": {**encounter, "number_inpatient": 0}, "changes": {"number_inpatient": 6}})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["delta"] == pytest.approx(body["scenario"]["probability"] - body["base"]["probability"], abs=1e-5)
    bad = client.post("/api/v1/predict/what-if", headers=analyst_h,
                      json={"base": encounter, "changes": {"time_in_hospital": 99}})
    assert bad.status_code == 422


def test_history_and_patients(client, clinician_h, encounter):
    ref = "P-HIST-001"
    for n in (0, 4):
        client.post("/api/v1/predict", json={**encounter, "patient_ref": ref, "number_inpatient": n}, headers=clinician_h)
    page = client.get("/api/v1/predictions", params={"q": "HIST", "size": 10}, headers=clinician_h).json()
    assert page["total"] == 2
    assert all(i["patient_ref"] == ref for i in page["items"])
    by_prob = client.get("/api/v1/predictions", params={"sort": "-probability", "size": 5}, headers=clinician_h).json()
    probs = [i["probability"] for i in by_prob["items"]]
    assert probs == sorted(probs, reverse=True)
    patient = client.get(f"/api/v1/patients/{ref}", headers=clinician_h).json()
    assert len(patient["predictions"]) == 2
    assert patient["latest_input"]["number_inpatient"] == 4
    plist = client.get("/api/v1/patients", params={"q": "HIST"}, headers=clinician_h).json()
    assert plist["items"][0]["n_predictions"] == 2
    assert client.get("/api/v1/patients/NOPE", headers=clinician_h).status_code == 404


def _batch_csv(n_good: int = 20) -> bytes:
    raw = apply_cohort_rules(load_raw(SAMPLE_CSV)).head(n_good)
    df = raw[RAW_INPUT_COLUMNS].copy()
    df.insert(0, "patient_ref", [f"B-{i:03d}" for i in range(len(df))])
    bad = df.head(2).copy()
    bad["time_in_hospital"] = 0
    bad["patient_ref"] = ["BAD-1", "BAD-2"]
    out = pd.concat([df, bad])
    buf = io.StringIO()
    out.to_csv(buf, index=False, na_rep="")
    return buf.getvalue().encode()


def test_batch_flow(client, clinician_h):
    content = _batch_csv(20)
    r = client.post("/api/v1/predict/batch", headers=clinician_h,
                    files={"file": ("discharges.csv", content, "text/csv")})
    assert r.status_code == 202, r.text
    job_id = r.json()["id"]
    job = client.get(f"/api/v1/predict/batch/{job_id}", headers=clinician_h).json()
    assert job["status"] == "done", job
    assert job["total_rows"] == 22
    assert job["scored_rows"] == 20
    assert job["failed_rows"] == 2
    assert {e["row"] for e in job["errors"]} == {21, 22}
    assert sum(job["summary"]["by_tier"].values()) == 20
    res = client.get(f"/api/v1/predict/batch/{job_id}/results", params={"size": 50}, headers=clinician_h).json()
    assert res["total"] == 20
    probs = [i["probability"] for i in res["items"]]
    assert probs == sorted(probs, reverse=True)
    dl = client.get(f"/api/v1/predict/batch/{job_id}/download", headers=clinician_h)
    assert dl.status_code == 200
    scored = pd.read_csv(io.StringIO(dl.text))
    assert len(scored) == 20
    assert {"probability", "risk_tier", "top_drivers"} <= set(scored.columns)
    jobs = client.get("/api/v1/predict/batch", headers=clinician_h).json()
    assert any(j["id"] == job_id for j in jobs)


def test_batch_rejects_bad_files(client, clinician_h):
    r = client.post("/api/v1/predict/batch", headers=clinician_h,
                    files={"file": ("x.txt", b"a,b\n1,2\n", "text/plain")})
    assert r.status_code == 415
    r = client.post("/api/v1/predict/batch", headers=clinician_h,
                    files={"file": ("x.csv", b"patient_ref,gender\nA,Male\n", "text/csv")})
    assert r.status_code == 400
    assert "Missing required columns" in r.json()["detail"]


def test_templates(client, clinician_h):
    t = client.get("/api/v1/predict/template", headers=clinician_h)
    assert t.status_code == 200
    header = t.text.splitlines()[0].split(",")
    assert header[0] == "patient_ref"
    assert set(RAW_INPUT_COLUMNS) <= set(header)
    s = client.get("/api/v1/predict/sample-batch", headers=clinician_h)
    assert s.status_code == 200
    assert len(s.text.splitlines()) == 51


def test_history_consistency_rule(client, clinician_h, encounter):
    r = client.post("/api/v1/predict", headers=clinician_h,
                    json={**encounter, "prior_encounters": 1, "prior_readmissions_any": 1, "prior_readmissions_30d": 2})
    assert r.status_code == 422


@pytest.mark.parametrize("name", ["catboost", "mlp", "ensemble"])
def test_every_model_family_serves_with_drivers(client, admin_h, clinician_h, encounter, name):
    models = client.get("/api/v1/models", headers=admin_h).json()
    original = next(m for m in models if m["is_active"])
    target = next(m for m in models if m["name"] == name)
    assert client.post(f"/api/v1/models/{target['id']}/activate", headers=admin_h).status_code == 200
    try:
        body = client.post("/api/v1/predict", json={**encounter, "number_inpatient": 1}, headers=clinician_h).json()
        assert body["model"]["name"] == name
        assert 0 < body["probability"] < 1
        assert body["drivers"], body
    finally:
        client.post(f"/api/v1/models/{original['id']}/activate", headers=admin_h)
