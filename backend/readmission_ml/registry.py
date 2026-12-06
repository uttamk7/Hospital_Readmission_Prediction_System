"""File-system model registry.

Layout:
    <registry>/manifest.json                      index of versions + recommended model
    <registry>/_shared/*.json, figures/*.png       dataset-level artefacts (EDA, comparison, lookups)
    <registry>/<name>/<version>/model.joblib       CalibratedModel (pipeline + calibrator)
    <registry>/<name>/<version>/model_card.json    metadata, metrics, threshold, tiers
    <registry>/<name>/<version>/{curves,thresholds,shap_global,fairness}.json
    <registry>/<name>/<version>/background.parquet raw rows for SHAP LinearExplainer
    <registry>/<name>/<version>/figures/*.png
"""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from .config import REGISTRY_DIR, SHARED_DIRNAME


def _json_default(o: Any):
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, np.floating):
        return float(o)
    if isinstance(o, np.ndarray):
        return o.tolist()
    if isinstance(o, datetime):
        return o.isoformat()
    raise TypeError(f"Not JSON serialisable: {type(o)}")


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, default=_json_default))
    tmp.replace(path)


def read_json(path: Path) -> Any:
    return json.loads(path.read_text())


def shared_dir(root: Path = REGISTRY_DIR) -> Path:
    d = root / SHARED_DIRNAME
    d.mkdir(parents=True, exist_ok=True)
    return d


def next_version(name: str, root: Path = REGISTRY_DIR) -> str:
    d = root / name
    nums = [int(m.group(1)) for p in d.glob("v*") if (m := re.fullmatch(r"v(\d+)", p.name))] if d.exists() else []
    return f"v{max(nums, default=0) + 1}"


def version_dir(name: str, version: str, root: Path = REGISTRY_DIR) -> Path:
    return root / name / version


def save_model(model: Any, name: str, version: str, root: Path = REGISTRY_DIR) -> Path:
    d = version_dir(name, version, root)
    d.mkdir(parents=True, exist_ok=True)
    path = d / "model.joblib"
    joblib.dump(model, path, compress=3)
    return path


def load_model(name: str, version: str, root: Path = REGISTRY_DIR) -> Any:
    return joblib.load(version_dir(name, version, root) / "model.joblib")


def load_card(name: str, version: str, root: Path = REGISTRY_DIR) -> dict:
    return read_json(version_dir(name, version, root) / "model_card.json")


def update_manifest(entries: list[dict], recommended: dict | None, root: Path = REGISTRY_DIR) -> dict:
    path = root / "manifest.json"
    manifest = read_json(path) if path.exists() else {"versions": [], "recommended": None}
    known = {(v["name"], v["version"]) for v in manifest["versions"]}
    for e in entries:
        if (e["name"], e["version"]) not in known:
            manifest["versions"].append(e)
    if recommended:
        manifest["recommended"] = recommended
    manifest["updated_at"] = datetime.now(UTC).isoformat()
    write_json(path, manifest)
    return manifest


def read_manifest(root: Path = REGISTRY_DIR) -> dict:
    path = root / "manifest.json"
    if not path.exists():
        return {"versions": [], "recommended": None}
    return read_json(path)
