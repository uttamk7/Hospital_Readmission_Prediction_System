from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

from .common import ModelRef, RiskTier


class Driver(BaseModel):
    feature: str
    label: str
    value: str
    contribution: float
    direction: Literal["increases", "decreases"]


class Recommendation(BaseModel):
    code: str
    text: str
    priority: Literal["high", "medium", "low"]


class PredictionOut(BaseModel):
    id: int | None = None
    patient_ref: str | None = None
    probability: float
    risk_tier: RiskTier
    threshold: float
    high_risk_min: float
    base_rate: float
    relative_risk: float
    percentile: float | None = None
    drivers: list[Driver]
    shap_units: str
    recommendations: list[Recommendation]
    model: ModelRef
    latency_ms: float
    created_at: datetime


class PredictionDetail(PredictionOut):
    input: dict[str, Any]
    source: str
    user_name: str | None = None
    batch_job_id: str | None = None


class PredictionListItem(BaseModel):
    id: int
    patient_ref: str | None
    probability: float
    risk_tier: RiskTier
    model: ModelRef
    source: str
    user_name: str | None
    top_driver: str | None
    age: str | None = None
    gender: str | None = None
    created_at: datetime


class WhatIfIn(BaseModel):
    """Re-score an encounter with some fields changed (counterfactual exploration)."""

    base: dict[str, Any]
    changes: dict[str, Any]


class WhatIfOut(BaseModel):
    base: PredictionOut
    scenario: PredictionOut
    delta: float
