from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel

from .common import ORMModel


class ModelVersionOut(ORMModel):
    id: int
    name: str
    version: str
    display_name: str
    algorithm: str
    is_active: bool
    is_recommended: bool
    threshold: float
    trained_at: datetime | None
    registered_at: datetime
    metrics_test: dict[str, Any]
    metrics_test_ci95: dict[str, Any] = {}
    cv: dict[str, Any] = {}
    risk_tiers: dict[str, Any] = {}
    hyperparameters: dict[str, Any] = {}
    training_seconds: float | None = None


class ActivateOut(BaseModel):
    ok: bool
    active: ModelVersionOut


class ThresholdRow(BaseModel):
    threshold: float
    tp: int
    fp: int
    tn: int
    fn: int
    recall: float
    specificity: float
    precision: float
    npv: float
    f1: float
    accuracy: float
    flagged_rate: float
