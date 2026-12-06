"""Request contract for one hospital encounter.

Field names (and the hyphenated aliases of combination drugs) match the raw dataset
columns exactly, so the saved sklearn pipeline consumes the payload without any
re-mapping in the API layer.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from readmission_ml.features import AGE_BRACKETS

AgeBracket = Literal["[0-10)", "[10-20)", "[20-30)", "[30-40)", "[40-50)",
                     "[50-60)", "[60-70)", "[70-80)", "[80-90)", "[90-100)"]
Med = Literal["No", "Steady", "Up", "Down"]
Race = Literal["Caucasian", "AfricanAmerican", "Hispanic", "Asian", "Other", "Missing"]

ICD9_PATTERN = r"^(\d{1,3}(\.\d{1,2})?|[VvEe]\d{1,3}(\.\d{1,2})?|\?)$"
EXCLUDED_DISCHARGE_IDS = {11, 13, 14, 19, 20, 21}

assert len(AGE_BRACKETS) == 10


EXAMPLE_ENCOUNTER: dict[str, Any] = {
        "patient_ref": "P-000123", "race": "Caucasian", "gender": "Female", "age": "[70-80)",
        "admission_type_id": 1, "discharge_disposition_id": 3, "admission_source_id": 7,
        "time_in_hospital": 6, "medical_specialty": "InternalMedicine", "num_lab_procedures": 55,
        "num_procedures": 1, "num_medications": 21, "number_outpatient": 0, "number_emergency": 2,
        "number_inpatient": 3, "diag_1": "428", "diag_2": "250.02", "diag_3": "403",
        "number_diagnoses": 9, "max_glu_serum": "None", "A1Cresult": ">8", "insulin": "Up",
        "metformin": "No", "change": "Ch", "diabetesMed": "Yes",
        "prior_encounters": 2, "prior_readmissions_30d": 1, "prior_readmissions_any": 1,
}


class EncounterIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True, str_strip_whitespace=True,
                              json_schema_extra={"example": EXAMPLE_ENCOUNTER})

    patient_ref: str | None = Field(None, max_length=64, pattern=r"^[A-Za-z0-9_\-\.]+$",
                                    description="Pseudonymous patient identifier (never a name)")
    race: Race = "Missing"
    gender: Literal["Male", "Female"]
    age: AgeBracket
    admission_type_id: int = Field(ge=1, le=8)
    discharge_disposition_id: int = Field(ge=1, le=30)
    admission_source_id: int = Field(ge=1, le=26)
    time_in_hospital: int = Field(ge=1, le=14, description="Length of stay in days (dataset range 1-14)")
    medical_specialty: str = Field("Missing", max_length=64)
    num_lab_procedures: int = Field(ge=0, le=150)
    num_procedures: int = Field(ge=0, le=10)
    num_medications: int = Field(ge=0, le=100)
    number_outpatient: int = Field(0, ge=0, le=60)
    number_emergency: int = Field(0, ge=0, le=80)
    number_inpatient: int = Field(0, ge=0, le=30)
    diag_1: str = Field(pattern=ICD9_PATTERN)
    diag_2: str = Field("?", pattern=ICD9_PATTERN)
    diag_3: str = Field("?", pattern=ICD9_PATTERN)
    number_diagnoses: int = Field(ge=1, le=16)
    max_glu_serum: Literal["None", "Norm", ">200", ">300"] = "None"
    A1Cresult: Literal["None", "Norm", ">7", ">8"] = "None"
    metformin: Med = "No"
    repaglinide: Med = "No"
    nateglinide: Med = "No"
    chlorpropamide: Med = "No"
    glimepiride: Med = "No"
    acetohexamide: Med = "No"
    glipizide: Med = "No"
    glyburide: Med = "No"
    tolbutamide: Med = "No"
    pioglitazone: Med = "No"
    rosiglitazone: Med = "No"
    acarbose: Med = "No"
    miglitol: Med = "No"
    troglitazone: Med = "No"
    tolazamide: Med = "No"
    insulin: Med = "No"
    glyburide_metformin: Med = Field("No", alias="glyburide-metformin")
    glipizide_metformin: Med = Field("No", alias="glipizide-metformin")
    glimepiride_pioglitazone: Med = Field("No", alias="glimepiride-pioglitazone")
    metformin_rosiglitazone: Med = Field("No", alias="metformin-rosiglitazone")
    metformin_pioglitazone: Med = Field("No", alias="metformin-pioglitazone")
    change: Literal["No", "Ch"] = "No"
    diabetesMed: Literal["Yes", "No"] = "No"
    prior_encounters: int = Field(0, ge=0, le=100, description="Earlier admissions in this health system's records")
    prior_readmissions_30d: int = Field(0, ge=0, le=100, description="Earlier admissions followed by a <30-day readmission")
    prior_readmissions_any: int = Field(0, ge=0, le=100, description="Earlier admissions followed by any readmission")

    @model_validator(mode="after")
    def _history_consistent(self):
        if self.prior_readmissions_30d > self.prior_readmissions_any:
            raise ValueError("prior_readmissions_30d cannot exceed prior_readmissions_any")
        if self.prior_readmissions_any > self.prior_encounters:
            raise ValueError("prior_readmissions_any cannot exceed prior_encounters")
        return self

    @field_validator("discharge_disposition_id")
    @classmethod
    def _not_expired(cls, v: int) -> int:
        if v in EXCLUDED_DISCHARGE_IDS:
            raise ValueError("Expired/hospice discharges are outside the model's population (cannot be readmitted)")
        return v

    @field_validator("diag_1", "diag_2", "diag_3")
    @classmethod
    def _upper(cls, v: str) -> str:
        return v.upper()

    @field_validator("medical_specialty")
    @classmethod
    def _specialty(cls, v: str) -> str:
        return v or "Missing"

    def to_row(self) -> dict[str, Any]:
        """Raw-column dict for the model pipeline ("?" / "Missing" become NaN like the training CSV)."""
        d = self.model_dump(by_alias=True, exclude={"patient_ref"})
        for c in ("diag_1", "diag_2", "diag_3"):
            if d[c] == "?":
                d[c] = None
        if d["race"] == "Missing":
            d["race"] = None
        if d["medical_specialty"] == "Missing":
            d["medical_specialty"] = None
        return d
