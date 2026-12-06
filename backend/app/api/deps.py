from __future__ import annotations

from collections.abc import Callable

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decode_token
from app.db.models import ModelVersion, User
from app.db.session import get_db
from app.services.model_service import LoadedModel, ModelManager

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{get_settings().API_PREFIX}/auth/token", auto_error=False)


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, detail=detail, headers={"WWW-Authenticate": "Bearer"})


def get_current_user(token: str | None = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> User:
    if not token:
        raise _unauthorized("Not authenticated")
    try:
        payload = decode_token(token)
    except jwt.ExpiredSignatureError as exc:
        raise _unauthorized("Session expired, please sign in again") from exc
    except jwt.InvalidTokenError as exc:
        raise _unauthorized("Invalid authentication token") from exc
    try:
        user_id = int(payload["sub"])
    except (KeyError, ValueError) as exc:
        raise _unauthorized("Invalid authentication token") from exc
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise _unauthorized("User not found or inactive")
    return user


def require_roles(*roles: str) -> Callable[..., User]:
    def checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail=f"Requires role: {', '.join(roles)}")
        return user

    return checker


def get_model_manager(request: Request) -> ModelManager:
    return request.app.state.models


def get_active_model(
    db: Session = Depends(get_db), mm: ModelManager = Depends(get_model_manager)
) -> tuple[ModelVersion, LoadedModel]:
    mv = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
    if mv is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="No active model. Train and register a model first.")
    try:
        lm = mm.get(mv.id, mv.name, mv.version, mv.display_name)
    except FileNotFoundError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=f"Model artefact missing for {mv.name}:{mv.version}") from exc
    return mv, lm


def get_model_version(model_id: int, db: Session = Depends(get_db)) -> ModelVersion:
    mv = db.get(ModelVersion, model_id)
    if mv is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Model version not found")
    return mv


CurrentUser = Depends(get_current_user)
AnyRole = Depends(require_roles("admin", "clinician", "analyst"))
Scorer = Depends(require_roles("admin", "clinician"))
AdminOnly = Depends(require_roles("admin"))
