"""CSV batch scoring executed as a background task."""

from __future__ import annotations

import csv
import io
import logging
import time
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd
from pydantic import ValidationError

from app.core import metrics
from app.core.config import get_settings
from app.db.models import BatchJob, ModelVersion, Prediction
from app.db.session import SessionLocal
from app.schemas.encounter import EncounterIn
from app.services.common import upsert_patient
from app.services.model_service import ModelManager

log = logging.getLogger(__name__)

REQUIRED_COLUMNS = [
    "gender", "age", "admission_type_id", "discharge_disposition_id", "admission_source_id",
    "time_in_hospital", "num_lab_procedures", "num_procedures", "num_medications", "diag_1",
    "number_diagnoses",
]
MAX_ERRORS_STORED = 500


def read_upload(content: bytes) -> pd.DataFrame:
    text = content.decode("utf-8-sig")
    return pd.read_csv(io.StringIO(text), dtype=str, keep_default_na=False)


def validate_columns(df: pd.DataFrame) -> list[str]:
    cols = {c.strip() for c in df.columns}
    return [c for c in REQUIRED_COLUMNS if c not in cols]


def csv_safe(value):
    """Neutralise spreadsheet formula injection in exported text cells (OWASP CSV injection)."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def _clean_record(rec: dict) -> dict:
    out = {}
    for k, v in rec.items():
        k = str(k).strip()
        if v is None:
            continue
        v = str(v).strip()
        if v == "":
            continue
        out[k] = v
    return out


def run_batch_job(job_id: str, csv_path: str, model_version_id: int, user_id: int | None, mm: ModelManager) -> None:
    settings = get_settings()
    db = SessionLocal()
    job = db.get(BatchJob, job_id)
    if job is None:
        db.close()
        return
    t0 = time.time()
    try:
        job.status = "running"
        db.commit()
        mv = db.get(ModelVersion, model_version_id)
        lm = mm.get(mv.id, mv.name, mv.version, mv.display_name)
        df = pd.read_csv(csv_path, dtype=str, keep_default_na=False)
        df.columns = [c.strip() for c in df.columns]
        records = df.to_dict(orient="records")
        job.total_rows = len(records)
        db.commit()

        errors: list[dict] = []
        valid: list[tuple[int, EncounterIn]] = []
        for i, rec in enumerate(records, start=1):
            try:
                valid.append((i, EncounterIn.model_validate(_clean_record(rec))))
            except ValidationError as exc:
                for e in exc.errors()[:3]:
                    loc = ".".join(str(x) for x in e.get("loc", ()))
                    errors.append({"row": i, "field": loc or None, "message": e.get("msg", "invalid")})
        job.failed_rows = len({e["row"] for e in errors})
        job.errors = errors[:MAX_ERRORS_STORED]
        db.commit()

        results_rows = []
        tiers = {"low": 0, "medium": 0, "high": 0}
        prob_sum = 0.0
        chunk = settings.BATCH_CHUNK_SIZE
        for start in range(0, len(valid), chunk):
            part = valid[start:start + chunk]
            payloads = [enc.model_dump(by_alias=True) for _, enc in part]
            scored = mm.score(lm, [enc.to_row() for _, enc in part], payloads, top_k=3, fast_explain=True)
            now = datetime.now(UTC)
            for (row_no, enc), payload, res in zip(part, payloads, scored, strict=True):
                patient = upsert_patient(db, enc.patient_ref, enc.gender, enc.age)
                db.add(Prediction(
                    patient_id=patient.id if patient else None, model_version_id=mv.id, user_id=user_id,
                    batch_job_id=job_id, source="batch", input=payload, probability=res["probability"],
                    risk_tier=res["risk_tier"], threshold=res["threshold"], drivers=res["drivers"],
                    recommendations=res["recommendations"], latency_ms=None, created_at=now,
                ))
                tiers[res["risk_tier"]] += 1
                prob_sum += res["probability"]
                metrics.PREDICTIONS.labels("batch", res["risk_tier"], mv.name).inc()
                top = [f"{d['label']}: {d['value']} ({'+' if d['contribution'] > 0 else '-'})" for d in res["drivers"][:3]]
                results_rows.append({
                    "row": row_no,
                    "patient_ref": enc.patient_ref or "",
                    "probability": res["probability"],
                    "risk_percent": round(res["probability"] * 100, 1),
                    "risk_tier": res["risk_tier"],
                    "relative_risk": res["relative_risk"],
                    "top_drivers": " | ".join(top),
                    "recommendations": " | ".join(r["text"] for r in res["recommendations"]),
                })
            job.scored_rows = start + len(part)
            db.commit()

        out_path = Path(settings.BATCH_DIR) / f"{job_id}_results.csv"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        results_rows.sort(key=lambda r: -r["probability"])
        fields = ["row", "patient_ref", "probability", "risk_percent", "risk_tier", "relative_risk",
                  "top_drivers", "recommendations"]
        with open(out_path, "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=fields)
            w.writeheader()
            w.writerows({k: csv_safe(v) for k, v in r.items()} for r in results_rows)

        n = len(valid)
        job.summary = {
            "by_tier": tiers,
            "mean_probability": round(prob_sum / n, 5) if n else None,
            "high_risk_share": round(tiers["high"] / n, 5) if n else None,
            "duration_seconds": round(time.time() - t0, 2),
        }
        job.result_path = str(out_path)
        job.status = "done"
        job.message = f"Scored {n} of {job.total_rows} rows" + (f"; {job.failed_rows} rows failed validation" if job.failed_rows else "")
        job.finished_at = datetime.now(UTC)
        db.commit()
        metrics.BATCH_JOBS.labels("done").inc()
        log.info("Batch %s done: %s", job_id, job.message)
    except Exception as exc:  # noqa: BLE001 - job must record any failure
        log.exception("Batch %s failed", job_id)
        db.rollback()
        job = db.get(BatchJob, job_id)
        if job is not None:
            job.status = "failed"
            job.message = f"Batch failed: {exc.__class__.__name__}: {exc}"[:500]
            job.finished_at = datetime.now(UTC)
            db.commit()
        metrics.BATCH_JOBS.labels("failed").inc()
    finally:
        db.close()
