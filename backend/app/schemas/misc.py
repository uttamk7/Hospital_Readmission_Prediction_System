from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

from .common import ModelRef, RiskTier
from .prediction import PredictionListItem


class BatchRowError(BaseModel):
    row: int
    field: str | None
    message: str


class BatchJobOut(BaseModel):
    id: str
    filename: str
    status: Literal["queued", "running", "done", "failed"]
    total_rows: int
    scored_rows: int
    failed_rows: int
    progress: float
    errors: list[BatchRowError]
    summary: dict[str, Any]
    message: str | None
    model: ModelRef | None
    created_at: datetime
    finished_at: datetime | None


class PatientListItem(BaseModel):
    id: int
    patient_ref: str
    gender: str | None
    age_bracket: str | None
    n_predictions: int
    last_probability: float | None
    last_risk_tier: RiskTier | None
    last_assessed_at: datetime | None


class PatientDetail(BaseModel):
    id: int
    patient_ref: str
    gender: str | None
    age_bracket: str | None
    created_at: datetime
    predictions: list[PredictionListItem]
    latest_input: dict[str, Any] | None


class AuditOut(BaseModel):
    id: int
    action: str
    entity: str | None
    entity_id: str | None
    meta: dict[str, Any]
    ip: str | None
    user_email: str | None
    created_at: datetime


class FieldOption(BaseModel):
    value: str | int
    label: str


class FieldSpec(BaseModel):
    name: str
    label: str
    type: Literal["select", "number", "text", "icd9", "med", "radio"]
    step: str
    required: bool
    default: Any = None
    min: int | None = None
    max: int | None = None
    options: list[FieldOption] | None = None
    help: str | None = None
    advanced: bool = False


class HealthOut(BaseModel):
    status: Literal["ok", "degraded"]
    version: str
    environment: str
    database: Literal["ok", "error"]
    model: dict[str, Any] | None
    uptime_seconds: float
