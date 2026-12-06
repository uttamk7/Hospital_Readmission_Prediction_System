# syntax=docker/dockerfile:1.7
# ---------- build: resolve locked dependencies into a venv ----------
FROM python:3.12-slim AS builder
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY --from=ghcr.io/astral-sh/uv:0.10.7 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-default-groups --no-install-project
COPY readmission_ml ./readmission_ml
COPY app ./app
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-default-groups --no-editable --reinstall-package readmission

# ---------- runtime: slim, non-root ----------
FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH" \
    MODEL_REGISTRY_DIR=/app/models/registry \
    READMIT_DATA_DIR=/app/data \
    BATCH_DIR=/app/data/batch \
    MPLCONFIGDIR=/tmp/matplotlib \
    NUMBA_CACHE_DIR=/tmp/numba
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/* \
    && groupadd --system app && useradd --system --gid app --home-dir /app app
WORKDIR /app
COPY --from=builder /app/.venv /app/.venv
COPY alembic ./alembic
COPY alembic.ini ./
COPY docker/entrypoint.sh /entrypoint.sh
# Trained model registry (run `make train` before building). Can be overridden with a volume.
COPY models/registry ./models/registry
RUN mkdir -p /app/data/batch /app/data/raw && chown -R app:app /app/data /app/models
USER app
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health/ready', timeout=4).status==200 else 1)"
ENTRYPOINT ["/entrypoint.sh"]
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers ${WEB_CONCURRENCY:-2} --proxy-headers --forwarded-allow-ips '*' --no-server-header"]

# ---------- trainer: runtime + PyTorch/ONNX export (docker compose --profile train) ----------
FROM builder AS trainer-deps
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-default-groups --group train --no-editable --reinstall-package readmission

FROM runtime AS trainer
COPY --from=trainer-deps /app/.venv /app/.venv
