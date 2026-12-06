"""Static metadata that drives the UI: form schema, ID lookups, ICD-9 search, examples."""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from fastapi import APIRouter, Depends, Query, Request

from app.api.deps import AnyRole, get_active_model
from app.core.config import get_settings
from app.schemas.encounter import EXCLUDED_DISCHARGE_IDS
from app.schemas.misc import FieldSpec
from readmission_ml.config import DATASET_CITATION, DATASET_NAME
from readmission_ml.features import AGE_BRACKETS, MED_COLS
from readmission_ml.registry import read_json

router = APIRouter(prefix="/meta", tags=["meta"], dependencies=[AnyRole])

MED_LABELS = {m: m.replace("-", " + ").title() for m in MED_COLS}
COMMON_MEDS = {"insulin", "metformin", "glipizide", "glyburide", "pioglitazone", "rosiglitazone", "glimepiride"}


def _shared(name: str) -> Any:
    path = get_settings().MODEL_REGISTRY_DIR / "_shared" / name
    return read_json(path) if path.exists() else None


@lru_cache(maxsize=1)
def _lookups() -> dict[str, dict[str, str]]:
    return _shared("lookups.json") or {}


def _opts(col: str, exclude: set[int] | None = None) -> list[dict]:
    out = []
    for k, v in _lookups().get(col, {}).items():
        if exclude and int(k) in exclude:
            continue
        label = v.strip() or "Unknown"
        if label in ("NULL", "Not Mapped", "Not Available", "Unknown/Invalid"):
            label = f"{label} (code {k})"
        out.append({"value": int(k), "label": label})
    return out


@router.get("/schema", response_model=list[FieldSpec], summary="Form field definitions for the assessment UI")
def schema(request: Request) -> list[dict]:
    specialties = [s for s in (_shared("specialties.json") or []) if s != "Missing"]
    yes_no_med = [{"value": v, "label": v} for v in ("No", "Steady", "Up", "Down")]
    fields: list[dict] = [
        {"name": "patient_ref", "label": "Patient reference", "type": "text", "step": "patient", "required": False,
         "help": "Pseudonymous ID such as P-000123. Never enter a name."},
        {"name": "age", "label": "Age bracket", "type": "select", "step": "patient", "required": True,
         "options": [{"value": a, "label": a.strip("[)").replace("-", "–") + " years"} for a in AGE_BRACKETS]},
        {"name": "gender", "label": "Gender", "type": "radio", "step": "patient", "required": True,
         "options": [{"value": "Female", "label": "Female"}, {"value": "Male", "label": "Male"}]},
        {"name": "race", "label": "Race", "type": "select", "step": "patient", "required": False, "default": "Missing",
         "options": [{"value": v, "label": lbl} for v, lbl in (("Caucasian", "Caucasian"), ("AfricanAmerican", "African American"),
                     ("Hispanic", "Hispanic"), ("Asian", "Asian"), ("Other", "Other"), ("Missing", "Not recorded"))]},
        {"name": "admission_type_id", "label": "Admission type", "type": "select", "step": "admission", "required": True,
         "default": 1, "options": _opts("admission_type_id")},
        {"name": "admission_source_id", "label": "Admission source", "type": "select", "step": "admission", "required": True,
         "default": 7, "options": _opts("admission_source_id")},
        {"name": "discharge_disposition_id", "label": "Discharge destination", "type": "select", "step": "admission",
         "required": True, "default": 1, "options": _opts("discharge_disposition_id", EXCLUDED_DISCHARGE_IDS),
         "help": "Expired and hospice discharges are excluded: those patients cannot be readmitted."},
        {"name": "medical_specialty", "label": "Admitting specialty", "type": "select", "step": "admission",
         "required": False, "default": "Missing",
         "options": [{"value": "Missing", "label": "Not recorded"}] + [{"value": s, "label": s} for s in specialties]},
        {"name": "time_in_hospital", "label": "Length of stay (days)", "type": "number", "step": "admission",
         "required": True, "min": 1, "max": 14, "default": 4},
        {"name": "number_inpatient", "label": "Inpatient admissions (past year)", "type": "number", "step": "utilisation",
         "required": True, "min": 0, "max": 30, "default": 0, "help": "Strongest single predictor in this dataset."},
        {"name": "number_emergency", "label": "Emergency visits (past year)", "type": "number", "step": "utilisation",
         "required": True, "min": 0, "max": 80, "default": 0},
        {"name": "number_outpatient", "label": "Outpatient visits (past year)", "type": "number", "step": "utilisation",
         "required": True, "min": 0, "max": 60, "default": 0},
        {"name": "prior_encounters", "label": "Earlier admissions on record", "type": "number", "step": "utilisation",
         "required": False, "min": 0, "max": 100, "default": 0,
         "help": "Admissions of this patient already in your records (any date)."},
        {"name": "prior_readmissions_any", "label": "...of which followed by a readmission", "type": "number",
         "step": "utilisation", "required": False, "min": 0, "max": 100, "default": 0},
        {"name": "prior_readmissions_30d", "label": "...of which followed by a 30-day readmission", "type": "number",
         "step": "utilisation", "required": False, "min": 0, "max": 100, "default": 0,
         "help": "A history of early readmission is one of the strongest signals."},
        {"name": "num_lab_procedures", "label": "Lab procedures this stay", "type": "number", "step": "utilisation",
         "required": True, "min": 0, "max": 150, "default": 43},
        {"name": "num_procedures", "label": "Non-lab procedures this stay", "type": "number", "step": "utilisation",
         "required": True, "min": 0, "max": 10, "default": 1},
        {"name": "num_medications", "label": "Distinct medications this stay", "type": "number", "step": "utilisation",
         "required": True, "min": 0, "max": 100, "default": 15},
        {"name": "diag_1", "label": "Primary diagnosis (ICD-9)", "type": "icd9", "step": "diagnoses", "required": True},
        {"name": "diag_2", "label": "Secondary diagnosis (ICD-9)", "type": "icd9", "step": "diagnoses", "required": False,
         "default": "?"},
        {"name": "diag_3", "label": "Additional diagnosis (ICD-9)", "type": "icd9", "step": "diagnoses", "required": False,
         "default": "?"},
        {"name": "number_diagnoses", "label": "Total number of diagnoses", "type": "number", "step": "diagnoses",
         "required": True, "min": 1, "max": 16, "default": 7},
        {"name": "A1Cresult", "label": "HbA1c result", "type": "select", "step": "labs_meds", "required": False,
         "default": "None", "options": [{"value": "None", "label": "Not measured"}, {"value": "Norm", "label": "Normal (<7%)"},
                                        {"value": ">7", "label": ">7%"}, {"value": ">8", "label": ">8%"}]},
        {"name": "max_glu_serum", "label": "Max glucose serum", "type": "select", "step": "labs_meds", "required": False,
         "default": "None", "options": [{"value": "None", "label": "Not measured"}, {"value": "Norm", "label": "Normal"},
                                        {"value": ">200", "label": ">200 mg/dL"}, {"value": ">300", "label": ">300 mg/dL"}]},
        {"name": "change", "label": "Diabetes medication changed", "type": "radio", "step": "labs_meds", "required": False,
         "default": "No", "options": [{"value": "No", "label": "No"}, {"value": "Ch", "label": "Yes"}]},
        {"name": "diabetesMed", "label": "Diabetes medication prescribed", "type": "radio", "step": "labs_meds",
         "required": False, "default": "No", "options": [{"value": "No", "label": "No"}, {"value": "Yes", "label": "Yes"}]},
    ]
    for med in MED_COLS:
        fields.append({"name": med, "label": MED_LABELS[med], "type": "med", "step": "labs_meds", "required": False,
                       "default": "No", "options": yes_no_med, "advanced": med not in COMMON_MEDS})
    return fields


@router.get("/lookups", summary="ID -> description maps from IDS_mapping.csv")
def lookups() -> dict[str, dict[str, str]]:
    return {k: {i: d.strip() for i, d in v.items()} for k, v in _lookups().items()}


@router.get("/icd9", summary="Search common ICD-9 codes seen in the data")
def icd9(q: str = Query("", max_length=40), limit: int = Query(20, ge=1, le=100)) -> list[dict]:
    options = _shared("icd9_options.json") or []
    q = q.strip().lower()
    if q:
        options = [o for o in options if o["code"].lower().startswith(q) or q in o["description"].lower()
                   or q in o["group"].lower()]
    return options[:limit]


@router.get("/examples", summary="Example encounters (high / medium / low risk) from the held-out test set")
def examples() -> list[dict]:
    return _shared("examples.json") or []


@router.get("/about", summary="Dataset, cohort and model-governance facts for the About page")
def about(active=Depends(get_active_model)) -> dict:
    mv, lm = active
    return {
        "dataset": {"name": DATASET_NAME, "citation": DATASET_CITATION,
                    "url": "https://archive.ics.uci.edu/dataset/296"},
        "cohort": _shared("cohort.json"),
        "split": _shared("split.json"),
        "active_model": {"id": mv.id, "name": mv.name, "version": mv.version, "display_name": mv.display_name,
                         "algorithm": mv.algorithm},
        "intended_use": lm.card.get("intended_use"),
        "limitations": lm.card.get("limitations", []),
        "threshold_rationale": lm.card.get("threshold_rationale"),
        "risk_tiers": lm.card.get("risk_tiers"),
        "calibration": lm.card.get("calibration"),
        "label_definition": "Positive class = readmitted within 30 days ('<30'); '>30' and 'NO' are negatives.",
        "exclusions": "Encounters ending in death or hospice (discharge IDs 11, 13, 14, 19, 20, 21) and invalid gender.",
    }
