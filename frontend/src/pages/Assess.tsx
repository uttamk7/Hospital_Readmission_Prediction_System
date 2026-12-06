import { Check } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Controller, useForm, type Control, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { LogoMark } from '@/components/brand/Logo'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Field, Input, Select } from '@/components/ui/Field'
import { Segmented } from '@/components/ui/Segmented'
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/States'
import { FIELD_UI, withUnit } from '@/features/assess/fieldUi'
import { buildEncounterSchema, defaultValues, STEPS, toPayload, valuesFromPayload, type FormValues } from '@/features/assess/formSchema'
import { Icd9Combobox } from '@/features/assess/Icd9Combobox'
import { ResultPanel } from '@/features/assess/ResultPanel'
import { WhatIfPanel } from '@/features/assess/WhatIfPanel'
import { apiErrorMessage, validationIssues } from '@/lib/api'
import { dateTime, fieldFromLoc } from '@/lib/format'
import { useExamples, usePredict, useSchema } from '@/lib/queries'
import type { Encounter, FieldSpec, Prediction } from '@/lib/types'
import { cn } from '@/lib/utils'

const DRAFT_KEY = 'thirty.assess.draft'
const FLOW = [...STEPS, { id: 'review', title: 'Review', description: 'Check the details, then estimate the risk.' }] as const
type FlowId = (typeof FLOW)[number]['id']

function readDraft(): FormValues | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    return raw ? (JSON.parse(raw) as FormValues) : null
  } catch {
    return null
  }
}

function MedGrid({ fields, control, showAll }: { fields: FieldSpec[]; control: Control<FormValues>; showAll: boolean }) {
  const visible = fields.filter((f) => showAll || !f.advanced)
  return (
    <div className="divide-y divide-line border-y border-line">
      {visible.map((f) => (
        <Controller
          key={f.name}
          name={f.name}
          control={control}
          render={({ field }) => (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2">
              <span className={cn('text-sm', field.value && field.value !== 'No' ? 'font-medium text-fg' : 'text-fg-2')}>{f.label}</span>
              <Segmented
                size="sm"
                ariaLabel={f.label}
                value={field.value || 'No'}
                onChange={field.onChange}
                options={(f.options ?? []).map((o) => ({ value: String(o.value), label: o.value === 'No' ? 'None' : o.label }))}
              />
            </div>
          )}
        />
      ))}
    </div>
  )
}

function optionLabel(f: FieldSpec, v: string) {
  const o = f.options?.find((x) => String(x.value) === v)
  return o ? o.label : v
}

function ReviewSummary({ fields, values, onEdit }: { fields: FieldSpec[]; values: FormValues; onEdit: (id: FlowId) => void }) {
  return (
    <div className="divide-y divide-line border-t border-line">
      {STEPS.map((s) => {
        const items = fields
          .filter((f) => f.step === s.id)
          .filter((f) => f.type !== 'med' || (values[f.name] && values[f.name] !== 'No'))
          .map((f) => {
            const raw = values[f.name] ?? ''
            const shown = raw === '' || raw === '?' ? '—' : f.type === 'number' ? withUnit(f.name, raw) : f.type === 'med' ? `${f.label}: ${raw.toLowerCase()}` : optionLabel(f, raw)
            return { key: f.name, label: f.type === 'med' ? 'Medication' : f.label, value: shown, mono: f.type === 'number' || f.type === 'icd9' || f.name === 'patient_ref' }
          })
        return (
          <section key={s.id} className="py-3">
            <div className="mb-1.5 flex items-baseline justify-between">
              <h3 className="text-sm font-medium text-fg">{s.title}</h3>
              <button type="button" onClick={() => onEdit(s.id)} className="text-sm text-accent-ink hover:underline" aria-label={`Edit ${s.title}`}>
                Edit
              </button>
            </div>
            <dl className="grid gap-x-8 gap-y-1 text-sm md:grid-cols-2">
              {items.map((it) => (
                <div key={it.key} className="flex min-w-0 items-baseline justify-between gap-3">
                  <dt className="min-w-0 text-muted">{it.label}</dt>
                  <dd className={cn('shrink-0 text-right text-fg', it.mono && 'num')}>{it.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )
      })}
    </div>
  )
}

export default function Assess() {
  const { data: fields, isLoading, error, refetch } = useSchema()
  const { data: examples = [] } = useExamples()
  const predict = usePredict()
  const [step, setStep] = useState<FlowId>('patient')
  const [showAllMeds, setShowAllMeds] = useState(false)
  const [result, setResult] = useState<Prediction | null>(null)
  const [lastPayload, setLastPayload] = useState<Encounter | null>(null)

  const schema = useMemo(() => (fields ? buildEncounterSchema(fields) : null), [fields])
  const resolver = useCallback<Resolver<FormValues>>(
    async (values) => {
      if (!schema) return { values, errors: {} }
      const r = schema.safeParse(values)
      if (r.success) return { values, errors: {} }
      const errors: Record<string, { type: string; message: string }> = {}
      for (const issue of r.error.issues) {
        const k = String(issue.path[0])
        if (!errors[k]) errors[k] = { type: 'validation', message: issue.message }
      }
      return { values: {}, errors }
    },
    [schema],
  )

  const form = useForm<FormValues>({ resolver, mode: 'onTouched', defaultValues: {} })
  const { control, register, handleSubmit, reset, trigger, setError, getValues, formState: { errors }, subscribe } = form

  useEffect(() => {
    if (fields) reset({ ...defaultValues(fields), ...(readDraft() ?? {}) })
  }, [fields, reset])

  useEffect(() => {
    return subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        try {
          sessionStorage.setItem(DRAFT_KEY, JSON.stringify(values))
        } catch {
          /* ignore */
        }
      },
    })
  }, [subscribe])

  const byStep = useMemo(() => {
    const m: Record<string, FieldSpec[]> = {}
    for (const f of fields ?? []) (m[f.step] ??= []).push(f)
    return m
  }, [fields])

  const stepIndex = FLOW.findIndex((s) => s.id === step)
  const stepHasError = (id: string) => (byStep[id] ?? []).some((f) => errors[f.name])

  const goTo = async (target: FlowId) => {
    const ti = FLOW.findIndex((s) => s.id === target)
    if (ti > stepIndex && step !== 'review') {
      const ok = await trigger((byStep[step] ?? []).map((f) => f.name))
      if (!ok) return
    }
    setStep(target)
    requestAnimationFrame(() => document.getElementById('assess-form')?.querySelector<HTMLElement>('input, select, button[role="radio"]')?.focus())
  }

  const onSubmit = async (values: FormValues) => {
    if (!fields) return
    const payload = toPayload(fields, values)
    try {
      const r = await predict.mutateAsync(payload)
      setResult(r)
      setLastPayload(payload)
      toast.success('Assessment saved', { description: r.patient_ref ? `Added to ${r.patient_ref}’s record` : 'Added to history' })
      if (window.innerWidth < 1280) setTimeout(() => document.getElementById('result')?.scrollIntoView({ behavior: 'smooth' }), 80)
    } catch (e) {
      const issues = validationIssues(e)
      if (issues.length) {
        let firstStep: FlowId | null = null
        for (const i of issues) {
          const name = fieldFromLoc(i.loc)
          if (!name) continue
          setError(name, { type: 'server', message: i.msg.replace(/^Value error, /, '') })
          const f = fields.find((x) => x.name === name)
          if (f && !firstStep) firstStep = f.step as FlowId
        }
        if (firstStep) setStep(firstStep)
        toast.error('Some details need correcting')
      } else toast.error(apiErrorMessage(e, 'The estimate could not be calculated'))
    }
  }

  const onInvalid = () => {
    const first = STEPS.find((s) => stepHasError(s.id))
    if (first) setStep(first.id)
    toast.error('Some details need correcting')
  }

  const loadExample = (key: string) => {
    const ex = examples.find((e) => e.key === key)
    if (!ex || !fields) return
    reset(valuesFromPayload(fields, ex.payload))
    setStep('review')
    setShowAllMeds(false)
    toast.message(`${ex.label} loaded`, { description: `A real encounter from the held-out test set (${ex.observed_outcome}).` })
  }

  const clearForm = () => {
    if (!fields) return
    reset(defaultValues(fields))
    setStep('patient')
    setResult(null)
    setLastPayload(null)
    try {
      sessionStorage.removeItem(DRAFT_KEY)
    } catch {
      /* ignore */
    }
  }

  // Enter in any field triggers the form's implicit submit; before the review step that means "continue".
  // (The ICD-9 combobox consumes Enter itself while its suggestion list is open.)
  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    if (step === 'review') return handleSubmit(onSubmit, onInvalid)(e)
    e.preventDefault()
    goTo(FLOW[stepIndex + 1].id)
  }

  const renderField = (f: FieldSpec) => {
    const err = errors[f.name]?.message as string | undefined
    const id = `f-${f.name}`
    const ui = FIELD_UI[f.name] ?? {}
    const common = { label: f.label, htmlFor: id, error: err, help: ui.help ?? f.help ?? undefined, required: f.required }
    if (f.type === 'select')
      return (
        <Field key={f.name} {...common}>
          <Select id={id} aria-invalid={!!err} aria-describedby={`${id}-desc`} {...register(f.name)}>
            {f.required && <option value="" disabled>Choose…</option>}
            {(f.options ?? []).map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
          </Select>
        </Field>
      )
    if (f.type === 'radio')
      return (
        <Field key={f.name} {...common}>
          <Controller
            name={f.name}
            control={control}
            render={({ field }) => (
              <Segmented ariaLabel={f.label} value={field.value ?? ''} onChange={field.onChange} options={(f.options ?? []).map((o) => ({ value: String(o.value), label: o.label }))} className="self-start" />
            )}
          />
        </Field>
      )
    if (f.type === 'icd9')
      return (
        <Field key={f.name} {...common}>
          <Controller
            name={f.name}
            control={control}
            render={({ field }) => <Icd9Combobox id={id} value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} invalid={!!err} />}
          />
        </Field>
      )
    if (f.type === 'number')
      return (
        <Field key={f.name} {...common}>
          <Input id={id} type="number" inputMode="numeric" unit={ui.unit} min={f.min ?? undefined} max={f.max ?? undefined} aria-invalid={!!err} aria-describedby={`${id}-desc`} className="num" {...register(f.name)} />
        </Field>
      )
    return (
      <Field key={f.name} {...common}>
        <Input id={id} aria-invalid={!!err} aria-describedby={`${id}-desc`} placeholder={ui.placeholder} className="num" autoComplete="off" {...register(f.name)} />
      </Field>
    )
  }

  const stepFields = byStep[step] ?? []
  const meds = stepFields.filter((f) => f.type === 'med')
  const plain = stepFields.filter((f) => f.type !== 'med')
  const current = FLOW[stepIndex]

  return (
    <div>
      {/* Print-only header for the patient summary */}
      <div className="print-only mb-6 border-b border-black pb-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-lg"><LogoMark size={22} mono /> <span className="serif">Thirty</span></span>
          <span className="text-sm">Readmission risk summary</span>
        </div>
        {result && (
          <p className="mt-2 text-sm">
            Patient {result.patient_ref ?? 'not linked'} · assessed {dateTime(result.created_at)}
          </p>
        )}
      </div>

      <div className="no-print">
        <PageHeader
          title="Assess a patient"
          description="Enter the discharge encounter. Thirty estimates the chance of readmission within 30 days, shows what drives it and suggests follow-up."
          actions={
            <>
              <Select aria-label="Load an example" className="h-9 w-48" value="" onChange={(e) => e.target.value && loadExample(e.target.value)} disabled={!examples.length}>
                <option value="">Load an example…</option>
                {examples.map((e) => <option key={e.key} value={e.key}>{e.label}</option>)}
              </Select>
              <Button variant="ghost" onClick={clearForm}>Clear form</Button>
            </>
          }
        />
      </div>

      {error ? (
        <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>
      ) : isLoading || !fields ? (
        <Card className="p-6"><LoadingBlock rows={8} /></Card>
      ) : (
        <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_460px] print:block">
          <div className="no-print min-w-0 space-y-6">
            <Card>
              <ol className="flex border-b border-line" aria-label="Steps">
                {FLOW.map((s, i) => {
                  const done = i < stepIndex
                  const isCurrent = s.id === step
                  const bad = s.id !== 'review' && stepHasError(s.id)
                  return (
                    <li key={s.id} className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => goTo(s.id)}
                        aria-current={isCurrent ? 'step' : undefined}
                        aria-label={`Step ${i + 1}: ${s.title}${bad ? ' (needs attention)' : ''}`}
                        className={cn(
                          'relative flex h-12 w-full items-center justify-center gap-2 px-2 text-sm transition-colors duration-150 lg:justify-start lg:px-4',
                          isCurrent ? 'text-fg' : 'text-muted hover:text-fg',
                        )}
                      >
                        <span
                          className={cn(
                            'num grid size-5 shrink-0 place-items-center rounded-full border text-xs',
                            bad ? 'border-high bg-high text-white' : isCurrent ? 'border-fg bg-fg text-bg' : done ? 'border-line-strong text-fg-2' : 'border-line-strong text-muted',
                          )}
                        >
                          {done && !bad ? <Check className="size-3" strokeWidth={2} /> : i + 1}
                        </span>
                        <span className={cn('truncate', isCurrent ? 'hidden font-medium sm:inline' : 'hidden lg:inline')}>{s.title}</span>
                        {isCurrent && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-fg" aria-hidden />}
                      </button>
                    </li>
                  )
                })}
              </ol>

              <form id="assess-form" onSubmit={onFormSubmit} noValidate className="p-5 sm:p-6">
                <div className="mb-6">
                  <p className="text-sm text-muted">Step {stepIndex + 1} of {FLOW.length}</p>
                  <h2 className="mt-0.5 text-lg font-semibold">{current.title}</h2>
                  <p className="mt-1 text-sm text-fg-2">{current.description}</p>
                </div>

                {step === 'review' ? (
                  <ReviewSummary fields={fields} values={getValues()} onEdit={(id) => setStep(id)} />
                ) : (
                  <>
                    <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">{plain.map(renderField)}</div>
                    {meds.length > 0 && (
                      <div className="mt-8">
                        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                          <h3 className="text-sm font-medium">Diabetes medication at discharge</h3>
                          <button type="button" className="text-sm text-accent-ink hover:underline" onClick={() => setShowAllMeds((v) => !v)}>
                            {showAllMeds ? 'Show common only' : `Show all ${meds.length}`}
                          </button>
                        </div>
                        <MedGrid fields={meds} control={control} showAll={showAllMeds} />
                      </div>
                    )}
                  </>
                )}

                <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
                  <Button variant="ghost" disabled={stepIndex === 0} onClick={() => setStep(FLOW[stepIndex - 1].id)}>
                    Back
                  </Button>
                  <div className="flex items-center gap-3">
                    {step !== 'review' && <span className="hidden text-xs text-faint sm:inline">Press Enter to continue</span>}
                    {step === 'review' ? (
                      <Button type="submit" loading={predict.isPending}>Estimate risk</Button>
                    ) : (
                      <Button type="submit">Continue</Button>
                    )}
                  </div>
                </div>
              </form>
            </Card>
            {result && lastPayload && <WhatIfPanel key={result.id ?? result.created_at} base={lastPayload} />}
          </div>

          <div id="result" className="print-full xl:sticky xl:top-20">
            <Card className="print-full p-5 sm:p-6">
              {predict.isPending && !result ? (
                <LoadingBlock rows={8} />
              ) : result ? (
                <ResultPanel result={result} />
              ) : (
                <EmptyState
                  title="No estimate yet"
                  description="Complete the form, or load a real encounter from the test set to see how a result reads."
                  action={examples.length > 0 && <Button variant="secondary" size="sm" onClick={() => loadExample('high')}>Load the high-risk example</Button>}
                />
              )}
            </Card>
          </div>
        </div>
      )}

      <p className="print-only mt-8 border-t border-black pt-2 text-xs">
        Research prototype for an academic capstone. Not a medical device and not for clinical decision-making. Estimates come from a model trained on historical data (UCI Diabetes 130-US Hospitals, 1999–2008).
      </p>
    </div>
  )
}
