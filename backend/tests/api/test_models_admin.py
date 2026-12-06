def test_list_and_compare(client, analyst_h):
    models = client.get("/api/v1/models", headers=analyst_h).json()
    assert len(models) == 8
    assert sum(m["is_active"] for m in models) == 1
    comp = client.get("/api/v1/models/compare", headers=analyst_h).json()
    assert {m["name"] for m in comp["models"]} >= {"logreg", "random_forest", "grad_boost", "catboost", "mlp", "ensemble"}
    n = len(comp["models"])
    assert len(comp["pairwise_auc_tests"]) == n * (n - 1) // 2
    assert comp["recommended"]["id"] is not None


def test_model_artefacts(client, analyst_h):
    mid = client.get("/api/v1/models", headers=analyst_h).json()[0]["id"]
    curves = client.get(f"/api/v1/models/{mid}/curves", headers=analyst_h).json()
    assert {"roc", "pr", "calibration", "calibration_raw", "base_rate"} <= set(curves)
    th = client.get(f"/api/v1/models/{mid}/thresholds", headers=analyst_h).json()
    assert len(th) == 99
    card = client.get(f"/api/v1/models/{mid}/card", headers=analyst_h).json()
    assert "intended_use" in card
    g = client.get(f"/api/v1/explain/global/{mid}", headers=analyst_h).json()
    assert g["importance"] and "figures" in g
    fair = client.get(f"/api/v1/analytics/fairness/{mid}", headers=analyst_h).json()
    assert {"gender", "race", "age_band"} <= set(fair["attributes"])
    assert client.get(f"/api/v1/explain/figures/{mid}/..%2Fsecret", headers=analyst_h).status_code in (400, 404)
    assert client.get("/api/v1/models/9999", headers=analyst_h).status_code == 404


def test_activate_requires_admin_and_switches(client, admin_h, analyst_h, clinician_h, encounter):
    models = client.get("/api/v1/models", headers=admin_h).json()
    original = next(m for m in models if m["is_active"])
    other = next(m for m in models if not m["is_active"])
    assert client.post(f"/api/v1/models/{other['id']}/activate", headers=analyst_h).status_code == 403
    r = client.post(f"/api/v1/models/{other['id']}/activate", headers=admin_h)
    assert r.status_code == 200
    assert r.json()["active"]["id"] == other["id"]
    pred = client.post("/api/v1/predict", json=encounter, headers=clinician_h).json()
    assert pred["model"]["id"] == other["id"]
    client.post(f"/api/v1/models/{original['id']}/activate", headers=admin_h)
    assert client.get("/api/v1/health").json()["model"]["name"] == original["name"]


def test_meta_endpoints(client, analyst_h):
    schema = client.get("/api/v1/meta/schema", headers=analyst_h).json()
    names = {f["name"] for f in schema}
    assert {"age", "diag_1", "insulin", "glyburide-metformin", "prior_readmissions_30d"} <= names
    disc = next(f for f in schema if f["name"] == "discharge_disposition_id")
    assert 11 not in {o["value"] for o in disc["options"]}
    icd = client.get("/api/v1/meta/icd9", params={"q": "250"}, headers=analyst_h).json()
    assert icd and all("description" in o for o in icd)
    ex = client.get("/api/v1/meta/examples", headers=analyst_h).json()
    assert {e["key"] for e in ex} == {"high", "medium", "low"}
    about = client.get("/api/v1/meta/about", headers=analyst_h).json()
    assert about["cohort"]["final_encounters"] > 0
    lookups = client.get("/api/v1/meta/lookups", headers=analyst_h).json()
    assert lookups["admission_type_id"]["1"] == "Emergency"


def test_examples_are_scoreable(client, clinician_h, analyst_h):
    for ex in client.get("/api/v1/meta/examples", headers=analyst_h).json():
        r = client.post("/api/v1/predict", json=ex["payload"], headers=clinician_h)
        assert r.status_code == 200, r.text


def test_analytics(client, analyst_h):
    s = client.get("/api/v1/analytics/summary", params={"days": 7}, headers=analyst_h).json()
    assert s["total"] >= 1
    assert len(s["daily"]) == 8
    assert set(s["by_tier"]) == {"low", "medium", "high"}
    assert s["active_model"]["roc_auc"] > 0.5
    eda = client.get("/api/v1/analytics/eda", headers=analyst_h).json()
    assert eda["overview"]["encounters"] > 0
    assert eda["by_number_inpatient"]


def test_admin_users_and_audit(client, admin_h, clinician_h):
    assert client.get("/api/v1/admin/users", headers=clinician_h).status_code == 403
    r = client.post("/api/v1/admin/users", headers=admin_h, json={
        "email": "New.User@readmit.demo", "full_name": "New User", "role": "clinician", "password": "Password123"})
    assert r.status_code == 201
    uid = r.json()["id"]
    assert r.json()["email"] == "new.user@readmit.demo"
    dup = client.post("/api/v1/admin/users", headers=admin_h, json={
        "email": "new.user@readmit.demo", "full_name": "Dup", "role": "clinician", "password": "Password123"})
    assert dup.status_code == 409
    weak = client.post("/api/v1/admin/users", headers=admin_h, json={
        "email": "weak@readmit.demo", "full_name": "Weak", "role": "clinician", "password": "aaaaaaaa"})
    assert weak.status_code == 422
    up = client.patch(f"/api/v1/admin/users/{uid}", headers=admin_h, json={"is_active": False})
    assert up.json()["is_active"] is False
    assert client.post("/api/v1/auth/login", json={"email": "new.user@readmit.demo", "password": "Password123"}).status_code == 401
    me = client.get("/api/v1/auth/me", headers=admin_h).json()
    assert client.patch(f"/api/v1/admin/users/{me['id']}", headers=admin_h, json={"role": "analyst"}).status_code == 400
    audit = client.get("/api/v1/admin/audit", headers=admin_h).json()
    actions = {i["action"] for i in audit["items"]}
    assert {"user.create", "user.update"} <= actions
    system = client.get("/api/v1/admin/system", headers=admin_h).json()
    assert system["counts"]["predictions"] >= 1
