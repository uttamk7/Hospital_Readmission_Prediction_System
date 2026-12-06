import { buildEncounterSchema, defaultValues, toPayload, valuesFromPayload } from '@/features/assess/formSchema'
import type { FieldSpec } from '@/lib/types'

const fields: FieldSpec[] = [
  { name: 'patient_ref', label: 'Ref', type: 'text', step: 'patient', required: false, advanced: false },
  { name: 'gender', label: 'Gender', type: 'radio', step: 'patient', required: true, advanced: false, options: [{ value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }] },
  { name: 'admission_type_id', label: 'Type', type: 'select', step: 'admission', required: true, default: 1, advanced: false, options: [{ value: 1, label: 'Emergency' }, { value: 3, label: 'Elective' }] },
  { name: 'time_in_hospital', label: 'LOS', type: 'number', step: 'admission', required: true, min: 1, max: 14, default: 4, advanced: false },
  { name: 'diag_1', label: 'Dx1', type: 'icd9', step: 'diagnoses', required: true, advanced: false },
  { name: 'diag_2', label: 'Dx2', type: 'icd9', step: 'diagnoses', required: false, default: '?', advanced: false },
  { name: 'glyburide-metformin', label: 'Glyb+Met', type: 'med', step: 'labs_meds', required: false, default: 'No', advanced: true, options: ['No', 'Steady', 'Up', 'Down'].map((v) => ({ value: v, label: v })) },
]
const schema = buildEncounterSchema(fields)
const valid = { ...defaultValues(fields), gender: 'Female', diag_1: '428' }

describe('encounter form schema', () => {
  it('accepts a valid encounter', () => {
    expect(schema.safeParse(valid).success).toBe(true)
  })

  it('enforces numeric ranges from the API schema', () => {
    const r = schema.safeParse({ ...valid, time_in_hospital: '0' })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0].message).toBe('Must be 1 or more')
    expect(schema.safeParse({ ...valid, time_in_hospital: '15' }).success).toBe(false)
    expect(schema.safeParse({ ...valid, time_in_hospital: '3.5' }).success).toBe(false)
  })

  it('validates ICD-9 codes, including stripped leading zeros and V/E codes', () => {
    for (const code of ['428', '250.83', '38', 'V57', 'e909']) expect(schema.safeParse({ ...valid, diag_1: code }).success).toBe(true)
    expect(schema.safeParse({ ...valid, diag_1: 'heart' }).success).toBe(false)
    expect(schema.safeParse({ ...valid, diag_1: '' }).success).toBe(false)
  })

  it('rejects names in the pseudonymous patient reference', () => {
    expect(schema.safeParse({ ...valid, patient_ref: 'John Smith' }).success).toBe(false)
    expect(schema.safeParse({ ...valid, patient_ref: 'P-000123' }).success).toBe(true)
  })

  it('requires a choice for required options', () => {
    expect(schema.safeParse({ ...valid, gender: '' }).success).toBe(false)
  })

  it('builds the API payload with numbers, "?" diagnoses and hyphenated drug names', () => {
    const payload = toPayload(fields, { ...valid, patient_ref: '', diag_1: 'v57', 'glyburide-metformin': 'Up' })
    expect(payload).toEqual({ gender: 'Female', admission_type_id: 1, time_in_hospital: 4, diag_1: 'V57', diag_2: '?', 'glyburide-metformin': 'Up' })
  })

  it('round-trips an example payload into form values', () => {
    const v = valuesFromPayload(fields, { gender: 'Male', admission_type_id: 3, time_in_hospital: 7, diag_1: '414', diag_2: '?' })
    expect(v.admission_type_id).toBe('3')
    expect(v.diag_2).toBe('')
    expect(toPayload(fields, v).admission_type_id).toBe(3)
  })
})
