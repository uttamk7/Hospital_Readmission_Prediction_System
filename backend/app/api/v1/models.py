"""Model registry, performance artefacts, explainability and fairness."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.api.deps import AdminOnly, AnyRole, get_model_manager, get_model_version
from app.core import metrics
from app.core.config import get_settings
from app.db.models import ModelVersion, User
from app.db.session import get_db
from app.schemas.models import ActivateOut, ModelVersionOut, ThresholdRow
from app.services.common import audit
from app.services.model_service import ModelManager
from readmission_ml.registry import read_json

router = APIRouter(tags=["models"], dependencies=[AnyRole])
SAFE_NAME = re.compile(r"^[a-z0-9_]{1,64}$")


def _vdir(mv: ModelVersion) -> Path:
    return get_settings().MODEL_REGISTRY_DIR / mv.artifact_path


def _artefact(mv: ModelVersion, name: str) -> Any:
    path = _vdir(mv) / name
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=f"{name} not available for this model")
    return read_json(path)


def model_out(mv: ModelVersion) -> dict:
    card = mv.card or {}
    return {
        "id": mv.id, "name": mv.name, "version": mv.version, "display_name": mv.display_name,
        "algorithm": mv.algorithm, "is_active": mv.is_active, "is_recommended": mv.is_recommended,
        "threshold": mv.threshold, "trained_at": mv.trained_at, "registered_at": mv.registered_at,
        "metrics_test": mv.metrics_test, "metrics_test_ci95": card.get("metrics_test_ci95", {}),
        "cv": card.get("cv", {}), "risk_tiers": card.get("risk_tiers", {}),
        "hyperparameters": card.get("hyperparameters", {}), "training_seconds": card.get("training_seconds"),
    }


@router.get("/models", response_model=list[ModelVersionOut], summary="All registered model versions")
def list_models(db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(select(ModelVersion).order_by(ModelVersion.name, ModelVersion.version.desc())).all()
    return [model_out(m) for m in rows]


@router.get("/models/compare", summary="Side-by-side comparison from the latest training run")
def compare(db: Session = Depends(get_db)) -> dict:
    path = get_settings().MODEL_REGISTRY_DIR / "_shared" / "comparison.json"
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="No comparison available; run training")
    comp = read_json(path)
    ids = {(m.name, m.version): m for m in db.scalars(select(ModelVersion)).all()}
    for row in comp["models"]:
        mv = ids.get((row["name"], row["version"]))
        row["id"] = mv.id if mv else None
        row["is_active"] = bool(mv and mv.is_active)
    rec = comp.get("recommended") or {}
    mv = ids.get((rec.get("name"), rec.get("version")))
    rec["id"] = mv.id if mv else None
    return comp


@router.get("/models/{model_id}", response_model=ModelVersionOut)
def get_model(mv: ModelVersion = Depends(get_model_version)) -> dict:
    return model_out(mv)


@router.get("/models/{model_id}/card", summary="Full model card (governance metadata)")
def get_card(mv: ModelVersion = Depends(get_model_version)) -> dict:
    return mv.card


@router.get("/models/{model_id}/curves", summary="ROC, PR and calibration points on the held-out test set")
def curves(mv: ModelVersion = Depends(get_model_version)) -> dict:
    return _artefact(mv, "curves.json")


@router.get("/models/{model_id}/thresholds", response_model=list[ThresholdRow],
            summary="Confusion matrix and metrics at every threshold 0.01-0.99")
def thresholds(mv: ModelVersion = Depends(get_model_version)) -> list[dict]:
    return _artefact(mv, "thresholds.json")


@router.post("/models/{model_id}/activate", response_model=ActivateOut, summary="Make this version serve predictions")
def activate(request: Request, mv: ModelVersion = Depends(get_model_version), db: Session = Depends(get_db),
             user: User = AdminOnly, mm: ModelManager = Depends(get_model_manager)) -> dict:
    try:
        mm.get(mv.id, mv.name, mv.version, mv.display_name)  # load first: fail before switching
    except FileNotFoundError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Model artefact missing on disk") from exc
    previous = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
    db.execute(update(ModelVersion).values(is_active=False))
    mv.is_active = True
    audit(db, user, "model.activate", "model_version", mv.id,
          {"model": f"{mv.name}:{mv.version}", "previous": f"{previous.name}:{previous.version}" if previous else None},
          request)
    db.commit()
    metrics.ACTIVE_MODEL.clear()
    metrics.ACTIVE_MODEL.labels(mv.name, mv.version).set(1)
    return {"ok": True, "active": model_out(mv)}


@router.get("/explain/global/{model_id}", summary="Global SHAP importance (+ odds ratios for logistic regression)")
def explain_global(mv: ModelVersion = Depends(get_model_version)) -> dict:
    data = _artefact(mv, "shap_global.json")
    figdir = _vdir(mv) / "figures"
    data["figures"] = sorted(p.stem for p in figdir.glob("*.png")) if figdir.exists() else []
    return data


@router.get("/explain/figures/{model_id}/{name}", summary="Model figure (PNG)", response_class=FileResponse)
def model_figure(name: str, mv: ModelVersion = Depends(get_model_version)) -> FileResponse:
    if not SAFE_NAME.match(name):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid figure name")
    path = _vdir(mv) / "figures" / f"{name}.png"
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Figure not found")
    return FileResponse(path, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@router.get("/analytics/fairness/{model_id}", summary="Subgroup performance audit on the test set")
def fairness(mv: ModelVersion = Depends(get_model_version)) -> dict:
    data = _artefact(mv, "fairness.json")
    data["overall"] = {k: mv.metrics_test.get(k) for k in ("recall", "precision", "roc_auc", "flagged_rate")}
    data["model"] = {"id": mv.id, "name": mv.name, "version": mv.version, "display_name": mv.display_name}
    return data
