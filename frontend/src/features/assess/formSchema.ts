import { z } from 'zod'
import type { Encounter, FieldSpec } from '@/lib/types'

export const ICD9_REGEX = /^(\d{1,3}(\.\d{1,2})?|[VvEe]\d{1,3}(\.\d{1,2})?|\?)$/
export const PATIENT_REF_REGEX = /^[A-Za-z0-9_.-]+$/

export const STEPS = [
  { id: 'patient', title: 'Patient', description: 'Who is being discharged. Use a pseudonymous reference, never a name.' },
  { id: 'admission', title: 'Admission', description: 'How the patient arrived, how long they stayed and where they are going.' },
  { id: 'utilisation', title: 'Utilisation', description: 'Hospital use in the past year and activity during this stay.' },
  { id: 'diagnoses', title: 'Diagnoses', description: 'Primary and secondary diagnoses as ICD-9 codes.' },
  { id: 'labs_meds', title: 'Labs and medication', description: 'Glycaemic tests and diabetes medication at discharge.' },
] as const
export type StepId = (typeof STEPS)[number]['id']

export type FormValues = Record<string, string>

function isNumericOptions(f: FieldSpec) {
  return !!f.options?.length && f.options.every((o) => typeof o.value === 'number')
}

/** Zod schema mirroring the backend EncounterIn rules (backend stays the source of truth). */
export function buildEncounterSchema(fields: FieldSpec[]) {
  const shape: Record<string, z.ZodType> = {}
  for (const f of fields) {
    let s: z.ZodType
    if (f.type === 'number') {
      const min = f.min ?? 0
      const max = f.max ?? 1000
      s = z
        .string()
        .trim()
        .min(1, 'Enter a number')
        .refine((v) => /^-?\d+$/.test(v), 'Enter a whole number')
        .refine((v) => Number(v) >= min, `Must be ${min} or more`)
        .refine((v) => Number(v) <= max, `Must be ${max} or fewer`)
    } else if (f.type === 'icd9') {
      const base = z.string().trim().refine((v) => v === '' || ICD9_REGEX.test(v), 'Enter an ICD-9 code such as 428, 250.83 or V57')
      s = f.required ? base.refine((v) => v !== '' && v !== '?', 'Enter the primary diagnosis') : base
    } else if (f.type === 'text') {
      s = z
        .string()
        .trim()
        .max(64, 'Keep it under 64 characters')
        .refine((v) => v === '' || PATIENT_REF_REGEX.test(v), 'Use letters, numbers, hyphens or dots only — no names or spaces')
    } else {
      const allowed = (f.options ?? []).map((o) => String(o.value))
      s = z.string().refine((v) => (!f.required && v === '') || allowed.includes(v), f.required ? 'Choose an option' : 'Choose one of the listed options')
    }
    shape[f.name] = s
  }
  return z.object(shape)
}

export function defaultValues(fields: FieldSpec[]): FormValues {
  const v: FormValues = {}
  for (const f of fields) {
    if (f.type === 'icd9') v[f.name] = f.default && f.default !== '?' ? String(f.default) : ''
    else v[f.name] = f.default === null || f.default === undefined ? '' : String(f.default)
  }
  return v
}

export function valuesFromPayload(fields: FieldSpec[], payload: Encounter): FormValues {
  const v = defaultValues(fields)
  for (const f of fields) {
    const raw = payload[f.name]
    if (raw === undefined || raw === null) continue
    v[f.name] = f.type === 'icd9' && raw === '?' ? '' : String(raw)
  }
  return v
}

/** Convert string form values into the API payload (numbers as numbers, '?' for empty diagnoses). */
export function toPayload(fields: FieldSpec[], values: FormValues): Encounter {
  const out: Encounter = {}
  for (const f of fields) {
    const v = (values[f.name] ?? '').trim()
    if (f.type === 'text') {
      if (v) out[f.name] = v
      continue
    }
    if (f.type === 'icd9') {
      out[f.name] = v ? v.toUpperCase() : '?'
      continue
    }
    if (v === '') continue
    out[f.name] = f.type === 'number' || isNumericOptions(f) ? Number(v) : v
  }
  return out
}
