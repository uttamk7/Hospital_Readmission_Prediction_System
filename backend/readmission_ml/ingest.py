"""Download and load the raw UCI dataset."""

from __future__ import annotations

import hashlib
import io
import logging
import urllib.request
import zipfile
from pathlib import Path

import pandas as pd

from .config import IDS_CSV, RAW_CSV, RAW_DIR, UCI_URL

log = logging.getLogger(__name__)


def download_if_missing(raw_dir: Path = RAW_DIR) -> Path:
    """Fetch the UCI zip and extract the two CSVs if they are not already present."""
    csv_path = raw_dir / "diabetic_data.csv"
    if csv_path.exists():
        return csv_path
    raw_dir.mkdir(parents=True, exist_ok=True)
    log.info("Downloading dataset from %s", UCI_URL)
    with urllib.request.urlopen(UCI_URL, timeout=120) as resp:  # noqa: S310 - fixed https URL
        payload = resp.read()
    with zipfile.ZipFile(io.BytesIO(payload)) as zf:
        for member in ("diabetic_data.csv", "IDS_mapping.csv"):
            # Write by basename only, never trusting paths inside the archive.
            (raw_dir / member).write_bytes(zf.read(member))
    return csv_path


def load_raw(path: Path = RAW_CSV) -> pd.DataFrame:
    """Read the raw CSV.

    The literal string "None" in A1Cresult / max_glu_serum means "test not performed",
    a meaningful category, so pandas' default NA parsing is disabled; only "?" is missing.
    """
    return pd.read_csv(path, keep_default_na=False, na_values=["?"], low_memory=False)


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_id_mappings(path: Path = IDS_CSV) -> dict[str, dict[str, str]]:
    """Parse IDS_mapping.csv (three stacked tables) into {column: {id: description}}."""
    mappings: dict[str, dict[str, str]] = {}
    current: str | None = None
    import csv

    with open(path, newline="", encoding="utf-8") as fh:
        for row in csv.reader(fh):
            if not row or all(not c.strip() for c in row):
                current = None
                continue
            key, desc = row[0].strip(), (row[1].strip() if len(row) > 1 else "")
            if not key.isdigit():
                current = key
                mappings[current] = {}
                continue
            if current is not None:
                mappings[current][key] = desc
    return mappings
