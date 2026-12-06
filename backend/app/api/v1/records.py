"""Prediction history and patients."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import AnyRole
from app.db.models import Patient, Prediction, User
from app.db.session import get_db
from app.schemas.common import Page
from app.schemas.misc import PatientDetail, PatientListItem
from app.schemas.prediction import PredictionDetail, PredictionListItem
from app.services.common import page_meta, prediction_list_item, prediction_out

router = APIRouter(tags=["records"])


@router.get("/predictions", response_model=Page[PredictionListItem], summary="Prediction history with filters")
def list_predictions(
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=200),
    tier: str | None = Query(None, pattern="^(low|medium|high)$"),
    source: str | None = Query(None, pattern="^(single|batch)$"),
    model_id: int | None = None,
    q: str | None = Query(None, max_length=64, description="patient_ref contains"),
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    sort: str = Query("-created_at", pattern="^-?(created_at|probability)$"),
    db: Session = Depends(get_db),
    user: User = AnyRole,
) -> dict:
    stmt = select(Prediction).outerjoin(Patient, Prediction.patient_id == Patient.id)
    if tier:
        stmt = stmt.where(Prediction.risk_tier == tier)
    if source:
        stmt = stmt.where(Prediction.source == source)
    if model_id:
        stmt = stmt.where(Prediction.model_version_id == model_id)
    if q:
        stmt = stmt.where(Patient.patient_ref.ilike(f"%{q}%"))
    if date_from:
        stmt = stmt.where(Prediction.created_at >= date_from)
    if date_to:
        stmt = stmt.where(Prediction.created_at <= date_to)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    col = Prediction.probability if sort.lstrip("-") == "probability" else Prediction.created_at
    order = col.desc() if sort.startswith("-") else col.asc()
    rows = db.scalars(
        stmt.options(joinedload(Prediction.patient), joinedload(Prediction.model_version), joinedload(Prediction.user))
        .order_by(order, Prediction.id.desc()).offset((page - 1) * size).limit(size)
    ).all()
    return {"items": [prediction_list_item(p) for p in rows], **page_meta(total, page, size)}


@router.get("/predictions/{prediction_id}", response_model=PredictionDetail)
def get_prediction(prediction_id: int, request: Request, db: Session = Depends(get_db), user: User = AnyRole) -> dict:
    pred = db.scalar(
        select(Prediction)
        .options(joinedload(Prediction.patient), joinedload(Prediction.model_version), joinedload(Prediction.user))
        .where(Prediction.id == prediction_id)
    )
    if pred is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Prediction not found")
    ref = pred.patient.patient_ref if pred.patient else None
    out = prediction_out(pred, ref, {"input": pred.input, "source": pred.source,
                                     "user_name": pred.user.full_name if pred.user else None,
                                     "batch_job_id": pred.batch_job_id})
    mm = request.app.state.models
    mv = pred.model_version
    if mm.is_loaded(mv.name, mv.version):
        out["percentile"] = mm.get(mv.id, mv.name, mv.version, mv.display_name).percentile(pred.probability)
    return out


@router.get("/patients", response_model=Page[PatientListItem], summary="Patients with their latest risk")
def list_patients(
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=200),
    q: str | None = Query(None, max_length=64),
    tier: str | None = Query(None, pattern="^(low|medium|high)$"),
    db: Session = Depends(get_db),
    user: User = AnyRole,
) -> dict:
    latest = (
        select(Prediction.patient_id, func.max(Prediction.id).label("last_id"), func.count(Prediction.id).label("n"))
        .where(Prediction.patient_id.is_not(None))
        .group_by(Prediction.patient_id)
        .subquery()
    )
    stmt = (
        select(Patient, latest.c.n, Prediction)
        .join(latest, latest.c.patient_id == Patient.id)
        .join(Prediction, Prediction.id == latest.c.last_id)
    )
    if q:
        stmt = stmt.where(Patient.patient_ref.ilike(f"%{q}%"))
    if tier:
        stmt = stmt.where(Prediction.risk_tier == tier)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(Prediction.created_at.desc()).offset((page - 1) * size).limit(size)).all()
    items = [
        {"id": p.id, "patient_ref": p.patient_ref, "gender": p.gender, "age_bracket": p.age_bracket,
         "n_predictions": int(n), "last_probability": pr.probability, "last_risk_tier": pr.risk_tier,
         "last_assessed_at": pr.created_at}
        for p, n, pr in rows
    ]
    return {"items": items, **page_meta(total, page, size)}


@router.get("/patients/{patient_ref}", response_model=PatientDetail)
def get_patient(patient_ref: str, db: Session = Depends(get_db), user: User = AnyRole) -> dict:
    p = db.scalar(select(Patient).where(Patient.patient_ref == patient_ref))
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Patient not found")
    preds = db.scalars(
        select(Prediction)
        .options(joinedload(Prediction.patient), joinedload(Prediction.model_version), joinedload(Prediction.user))
        .where(Prediction.patient_id == p.id)
        .order_by(Prediction.created_at.asc())
    ).all()
    return {
        "id": p.id, "patient_ref": p.patient_ref, "gender": p.gender, "age_bracket": p.age_bracket,
        "created_at": p.created_at, "predictions": [prediction_list_item(x) for x in preds],
        "latest_input": preds[-1].input if preds else None,
    }
