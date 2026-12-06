from __future__ import annotations

import logging

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import hash_password
from app.db.models import User

log = logging.getLogger(__name__)


def seed_users(db: Session, s: Settings) -> None:
    """Bootstrap an admin on an empty database; add demo users when enabled."""
    wanted: list[tuple[str, str, str, str]] = []
    if (db.scalar(select(func.count(User.id))) or 0) == 0 or s.SEED_DEMO_USERS:
        wanted.append((s.ADMIN_EMAIL, "System Administrator", "admin", s.ADMIN_PASSWORD))
    if s.SEED_DEMO_USERS:
        wanted += [
            ("clinician@readmit.demo", "Dr. Asha Rao (Clinician)", "clinician", s.DEMO_PASSWORD),
            ("analyst@readmit.demo", "Data Analyst", "analyst", s.DEMO_PASSWORD),
        ]
    for email, name, role, pw in wanted:
        email = email.lower()
        if db.scalar(select(User).where(User.email == email)) is None:
            db.add(User(email=email, full_name=name, role=role, password_hash=hash_password(pw)))
            log.info("Seeded %s user %s", role, email)
    db.commit()
