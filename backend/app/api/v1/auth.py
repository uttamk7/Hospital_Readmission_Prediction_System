from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.security import create_access_token, hash_password, verify_password
from app.db.models import User
from app.db.session import get_db
from app.schemas.auth import LoginIn, PasswordChange, TokenOut, UserOut
from app.services.common import RateLimiter, audit, client_ip

router = APIRouter(prefix="/auth", tags=["auth"])
login_limiter = RateLimiter(get_settings().LOGIN_RATE_LIMIT_PER_MINUTE, 60)

# Constant-time-ish dummy hash so unknown emails cost the same as wrong passwords.
_DUMMY_HASH = hash_password("dummy-password-for-timing")


def _authenticate(db: Session, email: str, password: str, request: Request) -> TokenOut:
    ip = client_ip(request) or "unknown"
    if not login_limiter.allow(ip):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many sign-in attempts. Try again in a minute.")
    user = db.scalar(select(User).where(User.email == email.strip().lower()))
    ok = verify_password(password, user.password_hash if user else _DUMMY_HASH)
    if not user or not ok or not user.is_active:
        audit(db, user, "auth.login_failed", "user", user.id if user else None, {"email": email}, request)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Email or password is incorrect")
    user.last_login_at = datetime.now(UTC)
    audit(db, user, "auth.login", "user", user.id, None, request)
    db.commit()
    token, expires = create_access_token(str(user.id), user.role)
    return TokenOut(access_token=token, expires_in=expires, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenOut, summary="Sign in with email + password (JSON)")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)) -> TokenOut:
    return _authenticate(db, body.email, body.password, request)


@router.post("/token", response_model=TokenOut, summary="OAuth2 password flow (used by Swagger 'Authorize')")
def token(request: Request, form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)) -> TokenOut:
    return _authenticate(db, form.username, form.password, request)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> User:
    return user


@router.post("/change-password", status_code=204)
def change_password(body: PasswordChange, request: Request, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)) -> None:
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    user.password_hash = hash_password(body.new_password)
    audit(db, user, "auth.password_changed", "user", user.id, None, request)
    db.commit()
