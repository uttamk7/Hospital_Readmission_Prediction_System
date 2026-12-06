"""Transparent, rule-based follow-up suggestions.

These are illustrative care-coordination prompts for a research prototype, not clinical
guidance. Each rule is deliberately simple so a reviewer can audit it.
"""

from __future__ import annotations

from typing import Any


def recommend(tier: str, drivers: list[dict], row: dict[str, Any]) -> list[dict]:
    recs: list[dict] = []
    driver_features = {d["feature"] for d in drivers if d.get("contribution", 0) > 0}

    def add(code: str, text: str, priority: str) -> None:
        if not any(r["code"] == code for r in recs):
            recs.append({"code": code, "text": text, "priority": priority})

    if tier == "high":
        add("TCM", "Enrol in a transitional-care programme and book a follow-up visit within 7 days of discharge.", "high")
    elif tier == "medium":
        add("CALL72", "Schedule a follow-up phone call within 72 hours of discharge.", "medium")
    else:
        add("STD", "Standard discharge education; routine follow-up with primary care.", "low")

    inpatient = int(row.get("number_inpatient", 0) or 0)
    emergency = int(row.get("number_emergency", 0) or 0)
    if inpatient >= 1 and (inpatient >= 2 or "number_inpatient" in driver_features):
        add("CASEMGR", f"{inpatient} inpatient admission(s) in the past year: consider case-manager referral.", "high")
    prior30 = int(row.get("prior_readmissions_30d", 0) or 0)
    if prior30 >= 1:
        add("PRIOR30", f"Readmitted within 30 days after {prior30} earlier admission(s): review what drove those "
                       "returns and close the gaps in this discharge plan.", "high")
    if emergency >= 2:
        add("ED", f"{emergency} emergency visits in the past year: review access to outpatient care.", "medium")

    a1c = row.get("A1Cresult", "None")
    change = row.get("change", "No")
    if a1c in (">7", ">8") and change == "No":
        add("A1C", "Elevated HbA1c without a medication change: review the diabetes regimen before discharge.", "medium")
    if a1c == "None":
        add("A1CTEST", "HbA1c was not measured this admission: consider testing to guide diabetes management.", "low")

    meds_active = sum(1 for k, v in row.items() if v in ("Steady", "Up", "Down") and k not in ("change",))
    if meds_active >= 3 or int(row.get("num_medications", 0) or 0) >= 25:
        add("MEDREC", "Polypharmacy: perform medication reconciliation and a pharmacist review.", "medium")

    disp = int(row.get("discharge_disposition_id", 1) or 1)
    age = str(row.get("age", ""))
    if disp == 1 and age in ("[70-80)", "[80-90)", "[90-100)"):
        add("HOME", "Older patient discharged home: assess home support and consider a home-health referral.", "medium")
    if disp in (3, 4, 22, 23, 24):
        add("HANDOFF", "Transfer to a care facility: send a structured hand-off including diabetes plan.", "medium")
    if int(row.get("time_in_hospital", 0) or 0) >= 7:
        add("LOS", "Long length of stay: confirm the patient's functional status and follow-up plan.", "low")
    return recs
