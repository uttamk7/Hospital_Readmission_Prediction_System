"""Shared helpers: audit logging, patient upsert, serialisation, rate limiting."""

from __future__ import annotations

import math
import threading
import time
from collections import defaultdict, deque
from typing import Any

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.logging import request_id_var
from app.db.models import AuditLog, Patient, Prediction, User


def client_ip(request: Request | None) -> str | None:
    if request is None:
        return None
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else None


def audit(db: Session, user: User | None, action: str, entity: str | None = None, entity_id: Any = None,
          meta: dict | None = None, request: Request | None = None) -> None:
    db.add(AuditLog(
        user_id=user.id if user else None,
        action=action,
        entity=entity,
        entity_id=str(entity_id) if entity_id is not None else None,
        meta=meta or {},
        ip=client_ip(request),
        request_id=request_id_var.get(),
    ))


def upsert_patient(db: Session, patient_ref: str | None, gender: str | None, age: str | None) -> Patient | None:
    if not patient_ref:
        return None
    p = db.scalar(select(Patient).where(Patient.patient_ref == patient_ref))
    if p is None:
        p = Patient(patient_ref=patient_ref, gender=gender, age_bracket=age)
        db.add(p)
        db.flush()
    else:
        p.gender = gender or p.gender
        p.age_bracket = age or p.age_bracket
    return p


def model_ref(mv) -> dict:
    return {"id": mv.id, "name": mv.name, "version": mv.version, "display_name": mv.display_name}


def prediction_out(pred: Prediction, patient_ref: str | None, extra: dict | None = None) -> dict:
    card = pred.model_version.card or {}
    base_rate = float(card.get("dataset", {}).get("split", {}).get("positive_rate_train", 0.11))
    return {
        "id": pred.id,
        "patient_ref": patient_ref,
        "probability": pred.probability,
        "risk_tier": pred.risk_tier,
        "threshold": pred.threshold,
        "high_risk_min": float(card.get("risk_tiers", {}).get("high_min", pred.threshold)),
        "base_rate": round(base_rate, 5),
        "relative_risk": round(pred.probability / base_rate, 3) if base_rate else 0.0,
        "percentile": None,
        "shap_units": card.get("shap_units", "log-odds"),
        "drivers": pred.drivers,
        "recommendations": pred.recommendations,
        "model": model_ref(pred.model_version),
        "latency_ms": pred.latency_ms or 0.0,
        "created_at": pred.created_at,
        **(extra or {}),
    }


def prediction_list_item(pred: Prediction) -> dict:
    top = next((d for d in pred.drivers if d.get("contribution", 0) > 0), None)
    return {
        "id": pred.id,
        "patient_ref": pred.patient.patient_ref if pred.patient else pred.input.get("patient_ref"),
        "probability": pred.probability,
        "risk_tier": pred.risk_tier,
        "model": model_ref(pred.model_version),
        "source": pred.source,
        "user_name": pred.user.full_name if pred.user else None,
        "top_driver": f"{top['label']}: {top['value']}" if top else None,
        "age": pred.input.get("age"),
        "gender": pred.input.get("gender"),
        "created_at": pred.created_at,
    }


def page_meta(total: int, page: int, size: int) -> dict:
    return {"total": total, "page": page, "size": size, "pages": max(1, math.ceil(total / size)) if size else 1}


class RateLimiter:
    """Small in-process sliding-window limiter (per worker). Use a shared store for multi-node."""

    def __init__(self, limit: int, window_seconds: float = 60.0) -> None:
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > self.window:
                q.popleft()
            if len(q) >= self.limit:
                return False
            q.append(now)
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
