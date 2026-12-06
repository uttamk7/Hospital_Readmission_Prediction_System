"""Loads registry models, scores encounters and builds human-readable explanations."""

from __future__ import annotations

import bisect
import copy
import json
import logging
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from readmission_ml.explain import make_explainer
from readmission_ml.features import FEATURE_LABELS, RAW_INPUT_COLUMNS, engineer, icd9_category
from readmission_ml.recommend import recommend
from readmission_ml.registry import load_model, read_json, version_dir

log = logging.getLogger(__name__)

NOT_RECORDED = "Not recorded"


@dataclass
class LoadedModel:
    db_id: int
    name: str
    version: str
    display_name: str
    card: dict
    model: Any
    explainer: Any
    threshold: float
    high_min: float
    base_rate: float
    shap_units: str
    # Percentile lookup from the test-set threshold table: share of patients scoring >= t.
    _pct_t: list[float] = field(default_factory=list)
    _pct_flagged: list[float] = field(default_factory=list)

    @property
    def ref(self) -> dict:
        return {"id": self.db_id, "name": self.name, "version": self.version, "display_name": self.display_name}

    def tier(self, p: float) -> str:
        if p >= self.high_min:
            return "high"
        if p >= self.threshold:
            return "medium"
        return "low"

    def percentile(self, p: float) -> float | None:
        if not self._pct_t:
            return None
        i = bisect.bisect_left(self._pct_t, p)
        if i >= len(self._pct_t):
            return 99.9
        flagged = self._pct_flagged[i]
        return round(max(0.0, min(100.0, (1 - flagged) * 100)), 1)


class ModelManager:
    """Process-local cache of loaded models. The DB decides which version is active."""

    def __init__(self, registry_dir: Path) -> None:
        self.registry_dir = registry_dir
        self._cache: dict[tuple[str, str], LoadedModel] = {}
        self._lock = threading.Lock()
        # LRU of single-row results: what-if sliders and repeated submissions are served instantly.
        self._results: OrderedDict[str, dict] = OrderedDict()
        self._results_lock = threading.Lock()
        self.result_cache_size = 1024
        self.lookups: dict[str, dict[str, str]] = {}
        shared = registry_dir / "_shared" / "lookups.json"
        if shared.exists():
            self.lookups = read_json(shared)
        from readmission_ml.config import RESOURCES_DIR

        self.icd9: dict[str, str] = read_json(RESOURCES_DIR / "icd9_categories.json")

    def get(self, db_id: int, name: str, version: str, display_name: str) -> LoadedModel:
        key = (name, version)
        lm = self._cache.get(key)
        if lm is not None:
            lm.db_id = db_id
            return lm
        with self._lock:
            lm = self._cache.get(key)
            if lm is None:
                lm = self._load(db_id, name, version, display_name)
                self._cache[key] = lm
        return lm

    def _load(self, db_id: int, name: str, version: str, display_name: str) -> LoadedModel:
        t0 = time.time()
        vdir = version_dir(name, version, self.registry_dir)
        card = read_json(vdir / "model_card.json")
        model = load_model(name, version, self.registry_dir)
        background = pd.read_parquet(vdir / "background.parquet") if (vdir / "background.parquet").exists() else None
        explainer = make_explainer(model, card.get("explainer", "tree"), background, self.lookups)
        lm = LoadedModel(
            db_id=db_id, name=name, version=version, display_name=display_name, card=card, model=model,
            explainer=explainer, threshold=float(card["threshold"]),
            high_min=float(card["risk_tiers"]["high_min"]),
            base_rate=float(card["dataset"]["split"]["positive_rate_train"]),
            shap_units=card.get("shap_units", explainer.units),
        )
        tpath = vdir / "thresholds.json"
        if tpath.exists():
            rows = read_json(tpath)
            lm._pct_t = [r["threshold"] for r in rows]
            lm._pct_flagged = [r["flagged_rate"] for r in rows]
        log.info("Loaded model %s:%s in %.2fs", name, version, time.time() - t0)
        return lm

    def is_loaded(self, name: str, version: str) -> bool:
        return (name, version) in self._cache

    # ------------------------------------------------------------------ scoring
    def score_cached(self, lm: LoadedModel, row: dict, payload: dict, top_k: int = 6) -> dict:
        """Single-row scoring with an LRU cache keyed by model version + encounter values."""
        key = f"{lm.name}:{lm.version}:{top_k}:" + json.dumps(row, sort_keys=True, default=str)
        with self._results_lock:
            hit = self._results.get(key)
            if hit is not None:
                self._results.move_to_end(key)
                return copy.deepcopy(hit)
        res = self.score(lm, [row], [payload], top_k=top_k)[0]
        with self._results_lock:
            self._results[key] = copy.deepcopy(res)
            while len(self._results) > self.result_cache_size:
                self._results.popitem(last=False)
        return res

    def score(self, lm: LoadedModel, rows: list[dict], payloads: list[dict], top_k: int = 6,
              explain: bool = True, fast_explain: bool = False) -> list[dict]:
        """rows: raw-column dicts (NaN-normalised); payloads: the original validated request dicts.

        fast_explain=True switches deep random forests to approximate (Saabas) attributions,
        which keeps large batch jobs fast; single predictions always use exact TreeSHAP.
        """
        X = pd.DataFrame(rows, columns=RAW_INPUT_COLUMNS)
        probs = lm.model.predict_proba(X)[:, 1]
        agg = None
        feats = None
        if explain:
            # fast_explain: Saabas attributions for deep forests, fewer permutations for permutation-Shapley.
            agg, _ = lm.explainer.aggregated(X, approximate=fast_explain)
            feats = engineer(X)
        out = []
        for i, p in enumerate(probs):
            p = float(p)
            tier = lm.tier(p)
            drivers: list[dict] = []
            if agg is not None:
                row_sv = agg[i]
                order = np.argsort(-np.abs(row_sv))[:top_k]
                for j in order:
                    f = lm.explainer.features[j]
                    c = float(row_sv[j])
                    if abs(c) < 1e-9:
                        continue
                    drivers.append({
                        "feature": f,
                        "label": FEATURE_LABELS.get(f, f),
                        "value": self.display_value(f, feats.iloc[i], payloads[i]),
                        "contribution": round(c, 5),
                        "direction": "increases" if c > 0 else "decreases",
                    })
            out.append({
                "probability": round(p, 5),
                "risk_tier": tier,
                "threshold": lm.threshold,
                "high_risk_min": lm.high_min,
                "base_rate": round(lm.base_rate, 5),
                "relative_risk": round(p / lm.base_rate, 3) if lm.base_rate else 0.0,
                "percentile": lm.percentile(p),
                "drivers": drivers,
                "shap_units": lm.shap_units,
                "recommendations": recommend(tier, drivers, payloads[i]),
                "model": lm.ref,
            })
        return out

    def display_value(self, feature: str, feat_row: pd.Series, payload: dict) -> str:
        if feature == "age_num":
            return str(payload.get("age", "")).strip("[)").replace("-", "–")
        if feature in ("admission_type_id", "discharge_disposition_id", "admission_source_id"):
            raw = str(payload.get(feature, ""))
            label = self.lookups.get(feature, {}).get(raw)
            return f"{label.strip()} ({raw})" if label else raw
        if feature.startswith("diag_") and feature.endswith("_grp"):
            code = payload.get(feature[:-4], "?")
            grp = feat_row[feature]
            return NOT_RECORDED if grp == "Missing" else f"{grp} ({code})"
        if feature.endswith("_code") and feature.startswith("diag_"):
            code = payload.get(feature[: -len("_code")], "?")
            cat = icd9_category(None if code in ("?", None) else code)
            if cat == "Missing":
                return NOT_RECORDED
            desc = self.icd9.get(cat)
            return f"{code} · {desc}" if desc else str(code)
        if feature in ("A1Cresult", "max_glu_serum"):
            v = payload.get(feature, "None")
            return "Not measured" if v == "None" else v
        if feature == "change":
            return "Yes" if payload.get("change") == "Ch" else "No"
        if feature in ("race", "medical_specialty"):
            v = payload.get(feature) or "Missing"
            return NOT_RECORDED if v == "Missing" else str(v)
        v = feat_row.get(feature)
        if isinstance(v, (float, np.floating)) and float(v).is_integer():
            return str(int(v))
        return str(v)
