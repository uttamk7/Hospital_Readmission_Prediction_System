from __future__ import annotations

import io
import time
from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import AnyRole, Scorer, get_active_model, get_model_manager
from app.core import metrics
from app.core.config import get_settings
from app.db.models import BatchJob, ModelVersion, Prediction, User
from app.db.session import get_db
from app.schemas.common import Page
from app.schemas.encounter import EXAMPLE_ENCOUNTER, EncounterIn
from app.schemas.misc import BatchJobOut
from app.schemas.prediction import PredictionListItem, PredictionOut, WhatIfIn, WhatIfOut
from app.services.batch import read_upload, run_batch_job, validate_columns
from app.services.common import audit, model_ref, page_meta, prediction_list_item, upsert_patient
from app.services.model_service import ModelManager
from readmission_ml.features import RAW_INPUT_COLUMNS

router = APIRouter(prefix="/predict", tags=["predict"])


@router.post("", response_model=PredictionOut, summary="Score one encounter, explain it, and store the result")
def predict(
    body: EncounterIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Scorer,
    active=Depends(get_active_model),
    mm: ModelManager = Depends(get_model_manager),
) -> dict:
    mv, lm = active
    t0 = time.perf_counter()
    payload = body.model_dump(by_alias=True)
    res = mm.score_cached(lm, body.to_row(), payload)
    latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    metrics.PREDICTION_LATENCY.labels(mv.name).observe(latency_ms / 1000)

    patient = upsert_patient(db, body.patient_ref, body.gender, body.age)
    pred = Prediction(
        patient_id=patient.id if patient else None, model_version_id=mv.id, user_id=user.id, source="single",
        input=payload, probability=res["probability"], risk_tier=res["risk_tier"], threshold=res["threshold"],
        drivers=res["drivers"], recommendations=res["recommendations"], latency_ms=latency_ms,
    )
    db.add(pred)
    db.flush()
    audit(db, user, "prediction.create", "prediction", pred.id,
          {"tier": res["risk_tier"], "probability": res["probability"], "model": f"{mv.name}:{mv.version}"}, request)
    db.commit()
    metrics.PREDICTIONS.labels("single", res["risk_tier"], mv.name).inc()
    return {**res, "id": pred.id, "patient_ref": body.patient_ref, "latency_ms": latency_ms,
            "created_at": pred.created_at}


@router.post("/what-if", response_model=WhatIfOut, summary="Compare an encounter with a modified scenario (not stored)")
def what_if(body: WhatIfIn, user: User = AnyRole, active=Depends(get_active_model),
            mm: ModelManager = Depends(get_model_manager)) -> dict:
    _, lm = active
    try:
        base = EncounterIn.model_validate(body.base)
        scenario = EncounterIn.model_validate({**base.model_dump(by_alias=True), **body.changes})
    except ValidationError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail=exc.errors(include_url=False)) from exc
    t0 = time.perf_counter()
    encs = [base, scenario]
    results = [mm.score_cached(lm, e.to_row(), e.model_dump(by_alias=True)) for e in encs]
    latency = round((time.perf_counter() - t0) * 1000, 2)
    from datetime import UTC, datetime

    now = datetime.now(UTC)
    out = [{**r, "id": None, "patient_ref": e.patient_ref, "latency_ms": latency, "created_at": now}
           for r, e in zip(results, encs, strict=True)]
    return {"base": out[0], "scenario": out[1], "delta": round(out[1]["probability"] - out[0]["probability"], 5)}


@router.get("/template", summary="Download a CSV template for batch scoring")
def template(user: User = AnyRole) -> StreamingResponse:
    cols = ["patient_ref", *RAW_INPUT_COLUMNS]
    example = {**{c: "" for c in cols}, **{k: v for k, v in EXAMPLE_ENCOUNTER.items()}}
    for c in cols:
        if example[c] == "" and c not in ("patient_ref",):
            example[c] = "No" if c not in ("diag_2", "diag_3", "race", "medical_specialty") else ""
    buf = io.StringIO()
    buf.write(",".join(cols) + "\n")
    buf.write(",".join(str(example[c]) for c in cols) + "\n")
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": 'attachment; filename="batch_template.csv"'})


@router.get("/sample-batch", summary="Download a 50-row sample file from the held-out test set")
def sample_batch(user: User = AnyRole) -> FileResponse:
    path = get_settings().MODEL_REGISTRY_DIR / "_shared" / "batch_example_50.csv"
    if not path.exists():
        raise HTTPException(404, "Sample not available; run training first")
    return FileResponse(path, media_type="text/csv", filename="batch_example_50.csv")


def _job_out(job: BatchJob, mv: ModelVersion | None) -> dict:
    total = job.total_rows or 0
    done = job.scored_rows + job.failed_rows
    progress = 1.0 if job.status in ("done", "failed") else (min(1.0, done / total) if total else 0.0)
    return {
        "id": job.id, "filename": job.filename, "status": job.status, "total_rows": job.total_rows,
        "scored_rows": job.scored_rows, "failed_rows": job.failed_rows, "progress": round(progress, 4),
        "errors": job.errors or [], "summary": job.summary or {}, "message": job.message,
        "model": model_ref(mv) if mv else None, "created_at": job.created_at, "finished_at": job.finished_at,
    }


@router.post("/batch", response_model=BatchJobOut, status_code=202, summary="Upload a CSV for background scoring")
async def batch(
    request: Request,
    background: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Scorer,
    active=Depends(get_active_model),
    mm: ModelManager = Depends(get_model_manager),
) -> dict:
    s = get_settings()
    if not (file.filename or "").lower().endswith(".csv"):
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="Upload a .csv file")
    content = await file.read(s.BATCH_MAX_BYTES + 1)
    if len(content) > s.BATCH_MAX_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                            detail=f"File exceeds {s.BATCH_MAX_BYTES // 1_000_000} MB")
    try:
        df = read_upload(content)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=f"Could not parse CSV: {exc}") from exc
    missing = validate_columns(df)
    if missing:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=f"Missing required columns: {', '.join(missing)}")
    if len(df) == 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="The file has no data rows")
    if len(df) > s.BATCH_MAX_ROWS:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=f"Maximum {s.BATCH_MAX_ROWS} rows per file")

    mv, _ = active
    job = BatchJob(user_id=user.id, model_version_id=mv.id, filename=Path(file.filename).name[:255],
                   total_rows=len(df), status="queued")
    db.add(job)
    db.flush()
    batch_dir = Path(s.BATCH_DIR)
    batch_dir.mkdir(parents=True, exist_ok=True)
    path = batch_dir / f"{job.id}.csv"
    path.write_bytes(content)
    audit(db, user, "batch.submit", "batch_job", job.id, {"rows": len(df), "filename": job.filename}, request)
    db.commit()
    background.add_task(run_batch_job, job.id, str(path), mv.id, user.id, mm)
    return _job_out(job, mv)


@router.get("/batch", response_model=list[BatchJobOut], summary="Recent batch jobs")
def list_batches(limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db), user: User = AnyRole) -> list[dict]:
    q = select(BatchJob).order_by(BatchJob.created_at.desc()).limit(limit)
    if user.role != "admin":
        q = q.where(BatchJob.user_id == user.id)
    jobs = db.scalars(q).all()
    return [_job_out(j, db.get(ModelVersion, j.model_version_id) if j.model_version_id else None) for j in jobs]


def _get_job(job_id: str, db: Session, user: User) -> BatchJob:
    job = db.get(BatchJob, job_id)
    if job is None or (user.role != "admin" and job.user_id != user.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Batch job not found")
    return job


@router.get("/batch/{job_id}", response_model=BatchJobOut)
def get_batch(job_id: str, db: Session = Depends(get_db), user: User = AnyRole) -> dict:
    job = _get_job(job_id, db, user)
    return _job_out(job, db.get(ModelVersion, job.model_version_id) if job.model_version_id else None)


@router.get("/batch/{job_id}/results", response_model=Page[PredictionListItem])
def batch_results(
    job_id: str,
    page: int = Query(1, ge=1),
    size: int = Query(50, ge=1, le=500),
    tier: str | None = Query(None, pattern="^(low|medium|high)$"),
    db: Session = Depends(get_db),
    user: User = AnyRole,
) -> dict:
    _get_job(job_id, db, user)
    base = select(Prediction).where(Prediction.batch_job_id == job_id)
    if tier:
        base = base.where(Prediction.risk_tier == tier)
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.scalars(
        base.options(joinedload(Prediction.patient), joinedload(Prediction.model_version), joinedload(Prediction.user))
        .order_by(Prediction.probability.desc()).offset((page - 1) * size).limit(size)
    ).all()
    return {"items": [prediction_list_item(p) for p in rows], **page_meta(total, page, size)}


@router.get("/batch/{job_id}/download", summary="Download scored results as CSV (sorted by risk)")
def batch_download(job_id: str, db: Session = Depends(get_db), user: User = AnyRole) -> FileResponse:
    job = _get_job(job_id, db, user)
    if job.status != "done" or not job.result_path or not Path(job.result_path).exists():
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Results are not ready yet")
    stem = Path(job.filename).stem
    return FileResponse(job.result_path, media_type="text/csv", filename=f"{stem}_scored.csv")
