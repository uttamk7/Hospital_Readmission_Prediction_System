from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import AnyRole
from app.core.config import get_settings
from app.db.session import get_db
from app.services.analytics import dashboard_summary
from readmission_ml.registry import read_json

router = APIRouter(prefix="/analytics", tags=["analytics"], dependencies=[AnyRole])
SAFE_NAME = re.compile(r"^[a-z0-9_]{1,64}$")


def _shared_dir():
    return get_settings().MODEL_REGISTRY_DIR / "_shared"


@router.get("/summary", summary="Dashboard KPIs and trends from stored predictions")
def summary(days: int = Query(30, ge=1, le=365), db: Session = Depends(get_db)) -> dict:
    return dashboard_summary(db, days)


@router.get("/eda", summary="Exploratory data analysis of the training dataset")
def eda() -> dict:
    path = _shared_dir() / "eda_summary.json"
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="EDA not available; run training")
    return read_json(path)


@router.get("/experiments", summary="Imbalance-handling and ablation experiments (cross-validated)")
def experiments() -> dict:
    path = _shared_dir() / "experiments.json"
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Experiments not run yet (make experiments)")
    return read_json(path)


@router.get("/figures", summary="List dataset-level report figures")
def figures() -> list[str]:
    d = _shared_dir() / "figures"
    return sorted(p.stem for p in d.glob("*.png")) if d.exists() else []


@router.get("/figures/{name}", response_class=FileResponse, summary="Dataset-level report figure (PNG)")
def figure(name: str) -> FileResponse:
    if not SAFE_NAME.match(name):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid figure name")
    path = _shared_dir() / "figures" / f"{name}.png"
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Figure not found")
    return FileResponse(path, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})
