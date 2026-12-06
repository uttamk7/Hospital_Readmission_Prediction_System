from __future__ import annotations

import platform

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import AdminOnly
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.models import AuditLog, BatchJob, ModelVersion, Patient, Prediction, User
from app.db.session import get_db
from app.schemas.auth import UserCreate, UserOut, UserUpdate
from app.schemas.common import Page
from app.schemas.misc import AuditOut
from app.services.common import audit, page_meta

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/users", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db), admin: User = AdminOnly) -> list[User]:
    return list(db.scalars(select(User).order_by(User.created_at)).all())


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, request: Request, db: Session = Depends(get_db), admin: User = AdminOnly) -> User:
    if db.scalar(select(User).where(User.email == body.email)):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="A user with this email already exists")
    user = User(email=body.email, full_name=body.full_name, role=body.role, password_hash=hash_password(body.password))
    db.add(user)
    db.flush()
    audit(db, admin, "user.create", "user", user.id, {"email": body.email, "role": body.role}, request)
    db.commit()
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, request: Request, db: Session = Depends(get_db),
                admin: User = AdminOnly) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.id == admin.id and (body.is_active is False or (body.role and body.role != "admin")):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate or demote yourself")
    changes = body.model_dump(exclude_unset=True, exclude={"password"})
    for k, v in changes.items():
        setattr(user, k, v)
    if body.password:
        user.password_hash = hash_password(body.password)
        changes["password"] = "reset"
    audit(db, admin, "user.update", "user", user.id, changes, request)
    db.commit()
    return user


@router.get("/audit", response_model=Page[AuditOut])
def audit_log(
    page: int = Query(1, ge=1),
    size: int = Query(50, ge=1, le=200),
    action: str | None = Query(None, max_length=64),
    db: Session = Depends(get_db),
    admin: User = AdminOnly,
) -> dict:
    stmt = select(AuditLog)
    if action:
        stmt = stmt.where(AuditLog.action.like(f"{action}%"))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.options(joinedload(AuditLog.user)).order_by(AuditLog.id.desc())
                      .offset((page - 1) * size).limit(size)).all()
    items = [{"id": r.id, "action": r.action, "entity": r.entity, "entity_id": r.entity_id, "meta": r.meta or {},
              "ip": r.ip, "user_email": r.user.email if r.user else None, "created_at": r.created_at} for r in rows]
    return {"items": items, **page_meta(total, page, size)}


@router.get("/system", summary="Runtime and data-volume overview")
def system(request: Request, db: Session = Depends(get_db), admin: User = AdminOnly) -> dict:
    s = get_settings()
    return {
        "app_version": s.APP_VERSION,
        "environment": s.APP_ENV,
        "python": platform.python_version(),
        "database": "sqlite" if s.is_sqlite else "postgresql",
        "registry_dir": str(s.MODEL_REGISTRY_DIR),
        "counts": {
            "users": db.scalar(select(func.count(User.id))),
            "patients": db.scalar(select(func.count(Patient.id))),
            "predictions": db.scalar(select(func.count(Prediction.id))),
            "batch_jobs": db.scalar(select(func.count(BatchJob.id))),
            "model_versions": db.scalar(select(func.count(ModelVersion.id))),
            "audit_events": db.scalar(select(func.count(AuditLog.id))),
        },
        "loaded_models": [f"{n}:{v}" for (n, v) in request.app.state.models._cache],
    }
