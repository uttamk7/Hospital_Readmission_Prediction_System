import type { Driver } from './types'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function stripCode(v: string) {
  return v.replace(/\s*\(\d+\)\s*$/, '').trim()
}

const MED_STATE: Record<string, string> = {
  Up: 'dose increased',
  Down: 'dose decreased',
  Steady: 'steady dose',
  No: 'not prescribed',
}

/** Turn a model driver into a sentence a clinician would write, e.g. "16 inpatient admissions in the past year". */
export function describeDriver(d: Pick<Driver, 'feature' | 'value' | 'label'>): string {
  const v = d.value
  const n = Number(v)
  const isNum = v !== '' && Number.isFinite(n)
  switch (d.feature) {
    case 'number_inpatient':
      return isNum ? `${plural(n, 'inpatient admission', 'inpatient admissions')} in the past year` : d.label
    case 'number_emergency':
      return isNum ? `${plural(n, 'emergency visit', 'emergency visits')} in the past year` : d.label
    case 'number_outpatient':
      return isNum ? `${plural(n, 'outpatient visit', 'outpatient visits')} in the past year` : d.label
    case 'total_visits':
      return isNum ? `${plural(n, 'prior visit', 'prior visits')} in total` : d.label
    case 'time_in_hospital':
      return isNum ? `Stayed ${plural(n, 'day', 'days')}` : d.label
    case 'num_medications':
      return isNum ? `${plural(n, 'medication', 'medications')} during the stay` : d.label
    case 'num_lab_procedures':
      return isNum ? `${plural(n, 'lab test', 'lab tests')} during the stay` : d.label
    case 'num_procedures':
      return isNum ? `${plural(n, 'procedure', 'procedures')} during the stay` : d.label
    case 'number_diagnoses':
      return isNum ? `${plural(n, 'diagnosis', 'diagnoses')} recorded` : d.label
    case 'n_med_changes':
      return isNum ? `${plural(n, 'diabetes medication change', 'diabetes medication changes')}` : d.label
    case 'n_meds_active':
      return isNum ? `${plural(n, 'active diabetes medication', 'active diabetes medications')}` : d.label
    case 'age_num':
      return `Aged ${v}`
    case 'prior_encounters':
      return isNum ? `${plural(n, 'earlier admission', 'earlier admissions')} on record` : d.label
    case 'prior_readmissions_30d':
      return isNum ? (n === 0 ? 'No earlier 30-day readmissions' : `Readmitted within 30 days after ${plural(n, 'earlier stay', 'earlier stays')}`) : d.label
    case 'prior_readmissions_any':
      return isNum ? (n === 0 ? 'No earlier readmissions' : `${plural(n, 'earlier readmission', 'earlier readmissions')}`) : d.label
    case 'diag_1_code':
      return v === 'Not recorded' ? 'No primary diagnosis code' : `Primary diagnosis ${v}`
    case 'diag_2_code':
      return v === 'Not recorded' ? 'No secondary diagnosis code' : `Secondary diagnosis ${v}`
    case 'diag_3_code':
      return v === 'Not recorded' ? 'No additional diagnosis code' : `Additional diagnosis ${v}`
    case 'discharge_disposition_id': {
      const t = stripCode(v)
        .replace(/^Discharged\/transferred(\/referred)?\s+(to|within)\s+/i, 'Discharged to ')
        .replace(/^Discharged to home$/i, 'Discharged home')
      return /^Discharged|^Left|^Admitted|^Still/i.test(t) ? t : `Discharged: ${t}`
    }
    case 'admission_type_id':
      return `${stripCode(v)} admission`
    case 'admission_source_id':
      return `Admitted via ${stripCode(v).toLowerCase()}`
    case 'medical_specialty':
      return v === 'Not recorded' ? 'Admitting specialty not recorded' : `Admitted under ${v.replace(/-/g, ' ')}`
    case 'diag_1_grp':
      return v === 'Not recorded' ? 'No primary diagnosis recorded' : `Primary diagnosis: ${v}`
    case 'diag_2_grp':
      return v === 'Not recorded' ? 'No secondary diagnosis' : `Secondary diagnosis: ${v}`
    case 'diag_3_grp':
      return v === 'Not recorded' ? 'No additional diagnosis' : `Additional diagnosis: ${v}`
    case 'A1Cresult':
      return v === 'Not measured' ? 'HbA1c not measured' : v === 'Norm' ? 'HbA1c normal' : `HbA1c ${v}%`
    case 'max_glu_serum':
      return v === 'Not measured' ? 'Glucose serum not measured' : v === 'Norm' ? 'Glucose serum normal' : `Glucose serum ${v} mg/dL`
    case 'change':
      return v === 'Yes' ? 'Diabetes medication changed' : 'Diabetes medication unchanged'
    case 'diabetesMed':
      return v === 'Yes' ? 'On diabetes medication' : 'No diabetes medication'
    case 'race':
      return v === 'Not recorded' ? 'Race not recorded' : `Race: ${v}`
    case 'gender':
      return v
    default:
      if (MED_STATE[v]) return `${d.label}: ${MED_STATE[v]}`
      return `${d.label}: ${v}`
  }
}

const LABEL_TO_FEATURE: Record<string, string> = {
  'Length of stay (days)': 'time_in_hospital',
  'Lab procedures': 'num_lab_procedures',
  'Procedures (non-lab)': 'num_procedures',
  'Medications administered': 'num_medications',
  'Outpatient visits (prior year)': 'number_outpatient',
  'Emergency visits (prior year)': 'number_emergency',
  'Inpatient admissions (prior year)': 'number_inpatient',
  'Number of diagnoses': 'number_diagnoses',
  Age: 'age_num',
  'Total prior visits': 'total_visits',
  'Diabetes medication changes': 'n_med_changes',
  'Active diabetes medications': 'n_meds_active',
  'Admission type': 'admission_type_id',
  'Discharge destination': 'discharge_disposition_id',
  'Admission source': 'admission_source_id',
  'Admitting specialty': 'medical_specialty',
  'Primary diagnosis group': 'diag_1_grp',
  'Secondary diagnosis group': 'diag_2_grp',
  'Additional diagnosis group': 'diag_3_grp',
  'HbA1c result': 'A1Cresult',
  'Max glucose serum': 'max_glu_serum',
  'Diabetes medication changed': 'change',
  'On diabetes medication': 'diabetesMed',
  Race: 'race',
  Gender: 'gender',
  'Earlier admissions on record': 'prior_encounters',
  'Earlier 30-day readmissions': 'prior_readmissions_30d',
  'Earlier readmissions (any time)': 'prior_readmissions_any',
  'Primary diagnosis code': 'diag_1_code',
  'Secondary diagnosis code': 'diag_2_code',
  'Additional diagnosis code': 'diag_3_code',
}

/** API list rows carry the top driver as "Label: value"; render it in plain language. */
export function describeTopDriver(text: string | null | undefined): string | null {
  if (!text) return null
  const i = text.indexOf(': ')
  if (i < 0) return text
  const label = text.slice(0, i)
  const value = text.slice(i + 2)
  const feature = LABEL_TO_FEATURE[label]
  return feature ? describeDriver({ feature, label, value }) : text
}
