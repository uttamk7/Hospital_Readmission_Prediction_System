"""Dashboard aggregates computed from stored predictions."""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.db.models import BatchJob, ModelVersion, Patient, Prediction
from app.services.common import model_ref, prediction_list_item


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def dashboard_summary(db: Session, days: int = 30) -> dict:
    now = datetime.now(UTC)
    since = now - timedelta(days=days)
    rows = db.execute(
        select(Prediction.created_at, Prediction.risk_tier, Prediction.probability, Prediction.source,
               Prediction.latency_ms)
        .where(Prediction.created_at >= since)
    ).all()

    by_tier = {"low": 0, "medium": 0, "high": 0}
    by_source: Counter = Counter()
    daily: dict[str, dict[str, int]] = defaultdict(lambda: {"low": 0, "medium": 0, "high": 0})
    prob_sum = 0.0
    lat = []
    for created_at, tier, prob, source, latency in rows:
        by_tier[tier] = by_tier.get(tier, 0) + 1
        by_source[source] += 1
        daily[_aware(created_at).date().isoformat()][tier] += 1
        prob_sum += prob
        if latency is not None:
            lat.append(latency)

    series = []
    for i in range(days, -1, -1):
        d = (now - timedelta(days=i)).date().isoformat()
        v = daily.get(d, {"low": 0, "medium": 0, "high": 0})
        series.append({"date": d, **v, "total": sum(v.values())})

    total = len(rows)
    recent_high = db.scalars(
        select(Prediction)
        .options(joinedload(Prediction.patient), joinedload(Prediction.model_version), joinedload(Prediction.user))
        .where(Prediction.risk_tier == "high")
        .order_by(Prediction.created_at.desc())
        .limit(8)
    ).all()

    # Most frequent risk-increasing drivers among recent predictions.
    recent = db.scalars(select(Prediction.drivers).order_by(Prediction.id.desc()).limit(2000)).all()
    drv_count: Counter = Counter()
    drv_sum: defaultdict = defaultdict(float)
    labels: dict[str, str] = {}
    for drivers in recent:
        for d in (drivers or [])[:3]:
            if d.get("contribution", 0) > 0:
                drv_count[d["feature"]] += 1
                drv_sum[d["feature"]] += d["contribution"]
                labels[d["feature"]] = d["label"]
    top_drivers = [
        {"feature": f, "label": labels[f], "count": c, "mean_contribution": round(drv_sum[f] / c, 5)}
        for f, c in drv_count.most_common(8)
    ]

    active = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
    active_info = None
    if active is not None:
        active_info = {
            **model_ref(active),
            "roc_auc": active.metrics_test.get("roc_auc"),
            "pr_auc": active.metrics_test.get("pr_auc"),
            "brier": active.metrics_test.get("brier"),
            "threshold": active.threshold,
        }

    return {
        "window_days": days,
        "total": total,
        "total_all_time": db.scalar(select(func.count(Prediction.id))) or 0,
        "patients": db.scalar(select(func.count(Patient.id))) or 0,
        "batch_jobs": db.scalar(select(func.count(BatchJob.id))) or 0,
        "by_tier": by_tier,
        "by_source": dict(by_source),
        "high_risk_rate": round(by_tier["high"] / total, 5) if total else 0.0,
        "flagged_rate": round((by_tier["high"] + by_tier["medium"]) / total, 5) if total else 0.0,
        "mean_probability": round(prob_sum / total, 5) if total else 0.0,
        "avg_latency_ms": round(sum(lat) / len(lat), 2) if lat else None,
        "daily": series,
        "recent_high": [prediction_list_item(p) for p in recent_high],
        "top_drivers": top_drivers,
        "active_model": active_info,
    }
