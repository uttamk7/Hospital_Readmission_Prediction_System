import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.security import create_access_token, decode_token, hash_password, verify_password


def test_production_rejects_default_secret():
    with pytest.raises(ValidationError, match="JWT_SECRET"):
        Settings(APP_ENV="production", ADMIN_PASSWORD="Str0ng-Admin-pass")


def test_production_rejects_default_admin_password():
    with pytest.raises(ValidationError, match="ADMIN_PASSWORD"):
        Settings(APP_ENV="production", JWT_SECRET="x" * 40)


def test_production_accepts_real_secrets():
    s = Settings(APP_ENV="production", JWT_SECRET="x" * 40, ADMIN_PASSWORD="Str0ng-Admin-pass")
    assert s.APP_ENV == "production"


def test_cors_origins_from_comma_string():
    s = Settings(CORS_ORIGINS="https://a.example.org, https://b.example.org")
    assert s.CORS_ORIGINS == ["https://a.example.org", "https://b.example.org"]


def test_cors_origins_from_environment(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:8080, https://app.example.org")
    assert Settings().CORS_ORIGINS == ["http://localhost:8080", "https://app.example.org"]
    monkeypatch.setenv("CORS_ORIGINS", '["https://only.example.org"]')
    assert Settings().CORS_ORIGINS == ["https://only.example.org"]


def test_csv_injection_neutralised():
    from app.services.batch import csv_safe

    assert csv_safe("=HYPERLINK(1)") == "'=HYPERLINK(1)"
    assert csv_safe("-1-1") == "'-1-1"
    assert csv_safe("P-0001") == "P-0001"
    assert csv_safe(0.25) == 0.25


def test_password_hash_and_token_roundtrip():
    h = hash_password("S3cret-pass")
    assert h != "S3cret-pass"
    assert verify_password("S3cret-pass", h)
    assert not verify_password("wrong", h)
    assert not verify_password("x", "not-a-hash")
    token, ttl = create_access_token("42", "clinician")
    payload = decode_token(token)
    assert payload["sub"] == "42"
    assert payload["role"] == "clinician"
    assert ttl > 0
