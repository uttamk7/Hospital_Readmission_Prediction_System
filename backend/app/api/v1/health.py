from __future__ import annotations

import time

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.models import ModelVersion
from app.db.session import get_db
from app.schemas.misc import HealthOut

router = APIRouter(tags=["health"])


def _status(request: Request, db: Session) -> HealthOut:
    s = get_settings()
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:  # noqa: BLE001
        db_ok = False
    model = None
    if db_ok:
        mv = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
        if mv is not None:
            model = {"name": mv.name, "version": mv.version, "display_name": mv.display_name,
                     "loaded": request.app.state.models.is_loaded(mv.name, mv.version)}
    healthy = db_ok and model is not None and model["loaded"]
    return HealthOut(
        status="ok" if healthy else "degraded",
        version=s.APP_VERSION,
        environment=s.APP_ENV,
        database="ok" if db_ok else "error",
        model=model,
        uptime_seconds=round(time.time() - request.app.state.started_at, 1),
    )


@router.get("/health", response_model=HealthOut, summary="Liveness + component status")
def health(request: Request, db: Session = Depends(get_db)) -> HealthOut:
    return _status(request, db)


@router.get("/health/ready", response_model=HealthOut, summary="Readiness: 503 until DB and model are ready")
def ready(request: Request, response: Response, db: Session = Depends(get_db)) -> HealthOut:
    st = _status(request, db)
    if st.status != "ok":
        response.status_code = 503
    return st
