"""Synchronise the on-disk model registry with the model_versions table."""

from __future__ import annotations

import logging
from datetime import datetime
from pathlib import Path

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.models import ModelVersion
from readmission_ml.registry import read_json, read_manifest, version_dir

log = logging.getLogger(__name__)


def sync_registry(db: Session, registry_dir: Path, default_model: str | None = None) -> int:
    manifest = read_manifest(registry_dir)
    recommended = manifest.get("recommended") or {}
    added = 0
    for entry in manifest.get("versions", []):
        name, version = entry["name"], entry["version"]
        vdir = version_dir(name, version, registry_dir)
        card_path = vdir / "model_card.json"
        if not card_path.exists():
            log.warning("Manifest lists %s:%s but %s is missing", name, version, card_path)
            continue
        mv = db.scalar(select(ModelVersion).where(ModelVersion.name == name, ModelVersion.version == version))
        if mv is None:
            card = read_json(card_path)
            mv = ModelVersion(
                name=name,
                version=version,
                display_name=card.get("display_name", name),
                algorithm=card.get("algorithm", ""),
                artifact_path=str(vdir.relative_to(registry_dir)),
                card=card,
                metrics_test=card.get("metrics_test", {}),
                threshold=float(card["threshold"]),
                trained_at=datetime.fromisoformat(card["created_at"]) if card.get("created_at") else None,
            )
            db.add(mv)
            added += 1
        mv.is_recommended = (recommended.get("name") == name and recommended.get("version") == version)
    db.flush()

    active = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
    if active is None:
        target = None
        if default_model and ":" in default_model:
            n, v = default_model.split(":", 1)
            target = db.scalar(select(ModelVersion).where(ModelVersion.name == n, ModelVersion.version == v))
        if target is None and recommended:
            target = db.scalar(select(ModelVersion).where(ModelVersion.name == recommended.get("name"),
                                                          ModelVersion.version == recommended.get("version")))
        if target is None:
            target = db.scalar(select(ModelVersion).order_by(ModelVersion.id.desc()))
        if target is not None:
            db.execute(update(ModelVersion).values(is_active=False))
            target.is_active = True
            log.info("Activated model %s:%s", target.name, target.version)
    db.commit()
    return added
