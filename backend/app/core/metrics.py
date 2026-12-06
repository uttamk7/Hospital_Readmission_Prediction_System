"""Prometheus metrics (per worker process)."""

from __future__ import annotations

from prometheus_client import CONTENT_TYPE_LATEST, Counter, Gauge, Histogram, generate_latest

HTTP_REQUESTS = Counter("http_requests_total", "HTTP requests", ["method", "route", "status"])
HTTP_LATENCY = Histogram(
    "http_request_duration_seconds", "HTTP request latency", ["method", "route"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
)
PREDICTIONS = Counter("predictions_total", "Risk predictions served", ["source", "tier", "model"])
PREDICTION_LATENCY = Histogram(
    "prediction_duration_seconds", "Model scoring + explanation latency", ["model"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5),
)
ACTIVE_MODEL = Gauge("active_model_info", "Currently active model", ["name", "version"])
BATCH_JOBS = Counter("batch_jobs_total", "Batch scoring jobs", ["status"])


def render() -> tuple[bytes, str]:
    return generate_latest(), CONTENT_TYPE_LATEST
