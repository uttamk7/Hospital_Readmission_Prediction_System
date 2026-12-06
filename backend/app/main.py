"""FastAPI application factory."""

from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from sqlalchemy import select
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.v1 import admin, analytics, auth, health, meta, models, predict, records
from app.core import metrics
from app.core.config import get_settings
from app.core.logging import configure_logging, request_id_var
from app.db.base import Base
from app.db.models import ModelVersion
from app.db.session import SessionLocal, engine
from app.services.model_service import ModelManager
from app.services.registry_sync import sync_registry
from app.services.seed import seed_users

log = logging.getLogger("app")

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
}


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    configure_logging(s.LOG_LEVEL, s.LOG_JSON)
    app.state.started_at = time.time()
    if s.AUTO_CREATE_TABLES:
        Base.metadata.create_all(engine)
    # One native thread per worker: tiny per-request matrices are slower with OpenMP fan-out, and
    # concurrency comes from uvicorn workers + the request threadpool. Tune with INFERENCE_THREADS.
    from threadpoolctl import threadpool_limits

    app.state.thread_limits = threadpool_limits(limits=s.INFERENCE_THREADS)
    app.state.models = ModelManager(s.MODEL_REGISTRY_DIR)
    with SessionLocal() as db:
        seed_users(db, s)
        added = sync_registry(db, s.MODEL_REGISTRY_DIR, s.DEFAULT_MODEL)
        if added:
            log.info("Registered %d new model version(s) from %s", added, s.MODEL_REGISTRY_DIR)
        active = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
        if active is not None:
            try:
                lm = app.state.models.get(active.id, active.name, active.version, active.display_name)
                _warm_up(app.state.models, lm)
                metrics.ACTIVE_MODEL.labels(active.name, active.version).set(1)
            except Exception:  # noqa: BLE001 - keep serving health endpoints
                log.exception("Failed to load active model %s:%s", active.name, active.version)
        else:
            log.warning("No model registered. Run `python -m readmission_ml.train` to train one.")
    log.info("%s %s started (%s)", s.APP_NAME, s.APP_VERSION, s.APP_ENV)
    yield


def _warm_up(mm: ModelManager, lm) -> None:
    """Score one example so lazy imports/initialisation happen before the first real request."""
    from app.schemas.encounter import EXAMPLE_ENCOUNTER, EncounterIn

    t0 = time.perf_counter()
    enc = EncounterIn.model_validate(EXAMPLE_ENCOUNTER)
    mm.score(lm, [enc.to_row()], [enc.model_dump(by_alias=True)])
    log.info("Warm-up scoring for %s:%s took %.0f ms", lm.name, lm.version, (time.perf_counter() - t0) * 1000)


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(
        title=s.APP_NAME,
        version=s.APP_VERSION,
        description=(
            "30-day hospital readmission risk prediction. Logistic Regression, Random Forest and Gradient "
            "Boosting models trained on the UCI Diabetes 130-US Hospitals dataset, with calibrated "
            "probabilities, SHAP explanations, batch scoring and a fairness audit.\n\n"
            "**Research prototype for an academic capstone. Not a medical device.**"
        ),
        lifespan=lifespan,
        docs_url=f"{s.API_PREFIX}/docs",
        redoc_url=f"{s.API_PREFIX}/redoc",
        openapi_url=f"{s.API_PREFIX}/openapi.json",
    )
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Request-ID", "X-Model-Version", "Content-Disposition"],
    )

    @app.middleware("http")
    async def request_context(request: Request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
        token = request_id_var.set(rid)
        start = time.perf_counter()
        status_code = 500
        try:
            response: Response = await call_next(request)
            status_code = response.status_code
        finally:
            duration = time.perf_counter() - start
            route = request.scope.get("route")
            route_path = getattr(route, "path", "unmatched")
            if s.METRICS_ENABLED and route_path.startswith(s.API_PREFIX):
                metrics.HTTP_REQUESTS.labels(request.method, route_path, str(status_code)).inc()
                metrics.HTTP_LATENCY.labels(request.method, route_path).observe(duration)
            if request.url.path.startswith(s.API_PREFIX):
                log.info("%s %s -> %s (%.1f ms)", request.method, request.url.path, status_code, duration * 1000,
                         extra={"method": request.method, "path": request.url.path, "status": status_code,
                                "duration_ms": round(duration * 1000, 1)})
            request_id_var.reset(token)
        response.headers["X-Request-ID"] = rid
        for k, v in SECURITY_HEADERS.items():
            response.headers.setdefault(k, v)
        if request.url.path.startswith(s.API_PREFIX) and "cache-control" not in response.headers:
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(StarletteHTTPException)
    async def http_exc(request: Request, exc: StarletteHTTPException):
        return JSONResponse({"detail": exc.detail, "request_id": request_id_var.get()}, status_code=exc.status_code,
                            headers=getattr(exc, "headers", None))

    @app.exception_handler(RequestValidationError)
    async def validation_exc(request: Request, exc: RequestValidationError):
        errors = [{"loc": list(e.get("loc", [])), "msg": e.get("msg", ""), "type": e.get("type", "")}
                  for e in exc.errors()]
        return JSONResponse({"detail": errors, "request_id": request_id_var.get()}, status_code=422)

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception):
        log.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse({"detail": "Internal server error", "request_id": request_id_var.get()}, status_code=500)

    for r in (health, auth, meta, predict, records, models, analytics, admin):
        app.include_router(r.router, prefix=s.API_PREFIX)

    @app.get("/metrics", include_in_schema=False)
    def prometheus_metrics() -> Response:
        body, ctype = metrics.render()
        return Response(body, media_type=ctype)

    _mount_frontend(app)
    return app


def _mount_frontend(app: FastAPI) -> None:
    """Optionally serve the built SPA (single-container deployments). nginx does this in docker-compose."""
    import os

    dist = os.getenv("FRONTEND_DIST")
    if not dist or not Path(dist, "index.html").exists():
        return
    root = Path(dist).resolve()
    index = root / "index.html"

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        candidate = (root / full_path).resolve()
        if full_path and candidate.is_file() and root in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})


app = create_app()
