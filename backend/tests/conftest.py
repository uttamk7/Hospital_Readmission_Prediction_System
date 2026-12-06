"""Test fixtures.

Environment variables are set *before* importing the app so the settings, engine and
registry all point at throw-away locations. A tiny registry is trained once per session
on the committed 3,000-patient fixture sample, so tests never need the full dataset.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

_TMP = Path(tempfile.mkdtemp(prefix="readmit-tests-"))
os.environ.update({
    "APP_ENV": "test",
    # Set TEST_DATABASE_URL to run the suite against PostgreSQL (use an empty, throw-away database).
    "DATABASE_URL": os.getenv("TEST_DATABASE_URL", f"sqlite:///{(_TMP / 'test.db').as_posix()}"),
    "MODEL_REGISTRY_DIR": str(_TMP / "registry"),
    "BATCH_DIR": str(_TMP / "batch"),
    "LOG_LEVEL": "WARNING",
    "SEED_DEMO_USERS": "true",
    "LOGIN_RATE_LIMIT_PER_MINUTE": "1000",
})

FIXTURES = Path(__file__).parent / "fixtures"
SAMPLE_CSV = FIXTURES / "diabetic_sample.csv"


@pytest.fixture(scope="session")
def registry_dir() -> Path:
    reg = Path(os.environ["MODEL_REGISTRY_DIR"])
    if not (reg / "manifest.json").exists():
        from readmission_ml.train import parse_args, run

        run(parse_args([
            "--data", str(SAMPLE_CSV), "--registry", str(reg), "--n-iter-scale", "0.1",
            "--bootstrap", "40", "--skip-figures", "--n-jobs", "2", "--quick",
        ]))
    return reg


@pytest.fixture(scope="session")
def client(registry_dir):
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c


def _login(client, email: str, password: str) -> dict:
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="session")
def admin_h(client) -> dict:
    return _login(client, "admin@readmit.demo", "Admin@12345")


@pytest.fixture(scope="session")
def clinician_h(client) -> dict:
    return _login(client, "clinician@readmit.demo", "Demo@12345")


@pytest.fixture(scope="session")
def analyst_h(client) -> dict:
    return _login(client, "analyst@readmit.demo", "Demo@12345")


@pytest.fixture()
def encounter() -> dict:
    from app.schemas.encounter import EXAMPLE_ENCOUNTER

    return dict(EXAMPLE_ENCOUNTER)
