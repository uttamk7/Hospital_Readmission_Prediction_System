"""Operational CLI.

    python -m app.cli create-admin --email ops@hospital.org --name "Ops" --password '...'
    python -m app.cli sync-registry
    python -m app.cli seed-demo --rows 400 --days 30     # populate the dashboard for a presentation
"""

from __future__ import annotations

import argparse
import random
import sys
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.models import BatchJob, ModelVersion, Prediction, User
from app.db.session import SessionLocal, engine
from app.schemas.encounter import EncounterIn
from app.services.common import upsert_patient
from app.services.model_service import ModelManager
from app.services.registry_sync import sync_registry


def create_admin(args: argparse.Namespace) -> None:
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == args.email.lower()))
        if user:
            user.password_hash = hash_password(args.password)
            user.role, user.is_active = "admin", True
            print(f"Updated existing user {args.email} -> admin")
        else:
            db.add(User(email=args.email.lower(), full_name=args.name, role="admin",
                        password_hash=hash_password(args.password)))
            print(f"Created admin {args.email}")
        db.commit()


def cmd_sync(_: argparse.Namespace) -> None:
    s = get_settings()
    with SessionLocal() as db:
        print(f"Registered {sync_registry(db, s.MODEL_REGISTRY_DIR, s.DEFAULT_MODEL)} new model version(s)")


def seed_demo(args: argparse.Namespace) -> None:
    """Score real held-out test encounters and spread them over the last N days (demo dashboards)."""
    import pandas as pd

    from readmission_ml.config import PROCESSED_DIR
    from readmission_ml.features import RAW_INPUT_COLUMNS

    s = get_settings()
    test_path = PROCESSED_DIR / "test.parquet"
    if not test_path.exists():
        sys.exit("data/processed/test.parquet not found - run training first")
    df = pd.read_parquet(test_path).sample(n=args.rows, random_state=args.seed)
    rng = random.Random(args.seed)
    with SessionLocal() as db:
        sync_registry(db, s.MODEL_REGISTRY_DIR, s.DEFAULT_MODEL)
        mv = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
        if mv is None:
            sys.exit("No active model")
        clinician = db.scalar(select(User).where(User.role == "clinician")) or db.scalar(select(User))
        mm = ModelManager(s.MODEL_REGISTRY_DIR)
        lm = mm.get(mv.id, mv.name, mv.version, mv.display_name)
        job = BatchJob(user_id=clinician.id if clinician else None, model_version_id=mv.id,
                       filename="demo_seed_test_set.csv", status="done", total_rows=len(df),
                       scored_rows=len(df), message="Demo data: real held-out test encounters",
                       finished_at=datetime.now(UTC))
        db.add(job)
        db.flush()
        encs, payloads = [], []
        for i, (_, row) in enumerate(df.iterrows()):
            rec = {c: row[c] for c in RAW_INPUT_COLUMNS}
            rec = {k: (v.item() if hasattr(v, "item") else v) for k, v in rec.items()}
            rec = {k: v for k, v in rec.items() if not (v is None or (isinstance(v, float) and v != v))}
            rec["patient_ref"] = f"DEMO-{int(row['patient_nbr']) % 10_000_000:07d}"
            enc = EncounterIn.model_validate(rec)
            encs.append(enc)
            payloads.append(enc.model_dump(by_alias=True))
            if len(encs) == 200 or i == len(df) - 1:
                scored = mm.score(lm, [e.to_row() for e in encs], payloads, top_k=4)
                for e, p, r in zip(encs, payloads, scored, strict=True):
                    when = datetime.now(UTC) - timedelta(days=rng.random() * args.days)
                    patient = upsert_patient(db, e.patient_ref, e.gender, e.age)
                    db.add(Prediction(patient_id=patient.id, model_version_id=mv.id,
                                      user_id=clinician.id if clinician else None, batch_job_id=job.id,
                                      source="batch", input=p, probability=r["probability"], risk_tier=r["risk_tier"],
                                      threshold=r["threshold"], drivers=r["drivers"],
                                      recommendations=r["recommendations"], latency_ms=None, created_at=when))
                encs, payloads = [], []
        db.commit()
        print(f"Seeded {len(df)} demo predictions over the last {args.days} days (batch job {job.id})")


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="python -m app.cli")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("create-admin")
    a.add_argument("--email", required=True)
    a.add_argument("--name", default="Administrator")
    a.add_argument("--password", required=True)
    a.set_defaults(func=create_admin)
    sub.add_parser("sync-registry").set_defaults(func=cmd_sync)
    d = sub.add_parser("seed-demo")
    d.add_argument("--rows", type=int, default=400)
    d.add_argument("--days", type=int, default=30)
    d.add_argument("--seed", type=int, default=11)
    d.set_defaults(func=seed_demo)
    args = ap.parse_args(argv)
    if get_settings().AUTO_CREATE_TABLES:
        Base.metadata.create_all(engine)
    args.func(args)


if __name__ == "__main__":
    main()
