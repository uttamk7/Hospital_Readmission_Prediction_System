def test_health(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"
    assert body["model"]["loaded"] is True
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert "X-Request-ID" in r.headers


def test_ready_and_metrics(client):
    assert client.get("/api/v1/health/ready").status_code == 200
    m = client.get("/metrics")
    assert m.status_code == 200
    assert "http_requests_total" in m.text


def test_login_success_and_me(client, clinician_h):
    r = client.get("/api/v1/auth/me", headers=clinician_h)
    assert r.status_code == 200
    assert r.json()["role"] == "clinician"


def test_login_wrong_password(client):
    r = client.post("/api/v1/auth/login", json={"email": "clinician@readmit.demo", "password": "nope"})
    assert r.status_code == 401
    assert r.json()["detail"] == "Email or password is incorrect"


def test_login_unknown_user_same_message(client):
    r = client.post("/api/v1/auth/login", json={"email": "ghost@readmit.demo", "password": "x"})
    assert r.status_code == 401
    assert r.json()["detail"] == "Email or password is incorrect"


def test_oauth2_token_form(client):
    r = client.post("/api/v1/auth/token", data={"username": "analyst@readmit.demo", "password": "Demo@12345"})
    assert r.status_code == 200
    assert r.json()["token_type"] == "bearer"


def test_requires_auth(client):
    assert client.get("/api/v1/models").status_code == 401
    r = client.get("/api/v1/models", headers={"Authorization": "Bearer not-a-jwt"})
    assert r.status_code == 401


def test_rate_limit(client):
    from app.api.v1.auth import login_limiter

    login_limiter.limit = 3
    try:
        codes = [client.post("/api/v1/auth/login", json={"email": "x@readmit.demo", "password": "x"}).status_code
                 for _ in range(5)]
        assert 429 in codes
    finally:
        login_limiter.limit = 1000
        login_limiter.reset()


def test_change_password_roundtrip(client, admin_h):
    client.post("/api/v1/admin/users", headers=admin_h, json={
        "email": "pwtest@readmit.demo", "full_name": "PW Test", "role": "analyst", "password": "Start1234"})
    r = client.post("/api/v1/auth/login", json={"email": "pwtest@readmit.demo", "password": "Start1234"})
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    bad = client.post("/api/v1/auth/change-password", headers=h,
                      json={"current_password": "wrong", "new_password": "Next12345"})
    assert bad.status_code == 400
    ok = client.post("/api/v1/auth/change-password", headers=h,
                     json={"current_password": "Start1234", "new_password": "Next12345"})
    assert ok.status_code == 204
    assert client.post("/api/v1/auth/login", json={"email": "pwtest@readmit.demo", "password": "Next12345"}).status_code == 200
