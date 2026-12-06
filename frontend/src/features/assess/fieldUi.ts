/** Presentation details for form fields that the API schema doesn't carry: units and helper text. */
export const FIELD_UI: Record<string, { unit?: string; help?: string; placeholder?: string }> = {
  patient_ref: { help: 'Pseudonymous ID, e.g. P-000123. Links repeat assessments.', placeholder: 'P-000123' },
  age: { help: 'Age band at admission.' },
  gender: {},
  race: { help: 'As recorded on the encounter.' },
  admission_type_id: { help: 'Urgency of the admission.' },
  admission_source_id: { help: 'Where the patient came from.' },
  discharge_disposition_id: { help: 'Death and hospice are excluded: those patients cannot be readmitted.' },
  medical_specialty: { help: 'Specialty of the admitting physician.' },
  time_in_hospital: { unit: 'days', help: 'Admission to discharge, 1–14 days.' },
  number_inpatient: { unit: 'stays', help: 'Inpatient admissions in the previous 12 months.' },
  number_emergency: { unit: 'visits', help: 'Emergency department visits in the previous 12 months.' },
  number_outpatient: { unit: 'visits', help: 'Outpatient visits in the previous 12 months.' },
  prior_encounters: { unit: 'stays', help: 'Earlier admissions of this patient in your records, any date.' },
  prior_readmissions_any: { unit: 'stays', help: 'How many of those earlier stays were followed by a readmission.' },
  prior_readmissions_30d: { unit: 'stays', help: 'How many were followed by a readmission within 30 days.' },
  num_lab_procedures: { unit: 'tests', help: 'Lab tests during this stay.' },
  num_procedures: { unit: 'procedures', help: 'Non-lab procedures during this stay.' },
  num_medications: { unit: 'drugs', help: 'Distinct medications given during this stay.' },
  diag_1: { help: 'Search by code or words, e.g. 428 or heart failure.' },
  diag_2: { help: 'Leave empty if none.' },
  diag_3: { help: 'Leave empty if none.' },
  number_diagnoses: { unit: 'total', help: 'All diagnoses on the encounter, 1–16.' },
  A1Cresult: { help: 'Most recent HbA1c during the stay.' },
  max_glu_serum: { help: 'Highest glucose serum result during the stay.' },
  change: { help: 'Any diabetes medication changed during the stay.' },
  diabetesMed: { help: 'Any diabetes medication prescribed at discharge.' },
}

const SINGULAR: Record<string, string> = {
  days: 'day', stays: 'stay', visits: 'visit', tests: 'test', procedures: 'procedure', drugs: 'drug',
}

/** "1 visit", "2 visits", "9 total": the unit agrees with the number. */
export function withUnit(name: string, raw: string | number): string {
  const unit = FIELD_UI[name]?.unit
  if (!unit) return String(raw)
  const n = Number(raw)
  return `${raw} ${n === 1 && SINGULAR[unit] ? SINGULAR[unit] : unit}`
}
