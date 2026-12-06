"""Application settings (12-factor: everything configurable via environment / .env)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from readmission_ml.config import BACKEND_DIR, REGISTRY_DIR

INSECURE_DEFAULT_SECRET = "dev-insecure-secret-change-me-0123456789"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "Readmission Risk API"
    APP_VERSION: str = "1.0.0"
    APP_ENV: Literal["development", "test", "production"] = "development"
    API_PREFIX: str = "/api/v1"

    DATABASE_URL: str = f"sqlite:///{(BACKEND_DIR / 'data' / 'app.db').as_posix()}"
    AUTO_CREATE_TABLES: bool = True  # production uses Alembic migrations instead

    JWT_SECRET: str = INSECURE_DEFAULT_SECRET
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 480

    # Comma-separated or JSON list in the environment.
    CORS_ORIGINS: Annotated[list[str], NoDecode] = ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:8080"]

    MODEL_REGISTRY_DIR: Path = REGISTRY_DIR
    DEFAULT_MODEL: str | None = None  # "name:version"; falls back to the registry's recommended model

    BATCH_DIR: Path = BACKEND_DIR / "data" / "batch"
    BATCH_MAX_ROWS: int = 10_000
    BATCH_MAX_BYTES: int = 5_000_000
    BATCH_CHUNK_SIZE: int = 500
    INFERENCE_THREADS: int = 1

    LOG_LEVEL: str = "INFO"
    LOG_JSON: bool = False

    SEED_DEMO_USERS: bool = True
    ADMIN_EMAIL: str = "admin@readmit.demo"
    ADMIN_PASSWORD: str = "Admin@12345"
    DEMO_PASSWORD: str = "Demo@12345"

    LOGIN_RATE_LIMIT_PER_MINUTE: int = 10
    METRICS_ENABLED: bool = True

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _split_origins(cls, v):
        if isinstance(v, str):
            v = v.strip()
            if v.startswith("["):
                import json

                return json.loads(v)
            return [o.strip() for o in v.split(",") if o.strip()]
        return v

    @model_validator(mode="after")
    def _production_guards(self):
        if self.APP_ENV == "production":
            if self.JWT_SECRET == INSECURE_DEFAULT_SECRET or len(self.JWT_SECRET) < 32:
                raise ValueError("JWT_SECRET must be set to a random string of >= 32 characters in production")
            if self.ADMIN_PASSWORD == "Admin@12345":
                raise ValueError("Set ADMIN_PASSWORD to a non-default value in production")
        return self

    @property
    def is_sqlite(self) -> bool:
        return self.DATABASE_URL.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
