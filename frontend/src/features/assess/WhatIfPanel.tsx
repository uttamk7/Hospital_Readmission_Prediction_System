import { ArrowRight, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { Button } from '@/components/ui/Button'
import { Panel } from '@/components/ui/Card'
import { Select } from '@/components/ui/Field'
import { apiErrorMessage } from '@/lib/api'
import { pct } from '@/lib/format'
import { useWhatIf } from '@/lib/queries'
import type { Encounter, WhatIfOut } from '@/lib/types'
import { cn } from '@/lib/utils'

const SLIDERS = [
  { name: 'number_inpatient', label: 'Inpatient admissions, past year', unit: 'stays', min: 0, max: 21 },
  { name: 'number_emergency', label: 'Emergency visits, past year', unit: 'visits', min: 0, max: 20 },
  { name: 'time_in_hospital', label: 'Length of stay', unit: 'days', min: 1, max: 14 },
  { name: 'num_medications', label: 'Medications this stay', unit: 'drugs', min: 1, max: 60 },
  { name: 'number_diagnoses', label: 'Diagnoses recorded', unit: 'total', min: 1, max: 16 },
]

const A1C = [
  { value: 'None', label: 'Not measured' },
  { value: 'Norm', label: 'Normal' },
  { value: '>7', label: 'Above 7%' },
  { value: '>8', label: 'Above 8%' },
]

export function WhatIfPanel({ base }: { base: Encounter }) {
  const initial = useMemo(() => {
    const v: Encounter = {}
    for (const s of SLIDERS) v[s.name] = Number(base[s.name] ?? s.min)
    v.A1Cresult = String(base.A1Cresult ?? 'None')
    return v
  }, [base])
  const [changes, setChanges] = useState<Encounter>(initial)
  const [out, setOut] = useState<WhatIfOut | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(true)
  const whatIf = useWhatIf()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef(0)
  const { mutateAsync } = whatIf

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const reqId = ++latest.current
      mutateAsync({ base, changes })
        .then((r) => {
          if (reqId !== latest.current) return
          setOut(r)
          setErr(null)
        })
        .catch((e) => reqId === latest.current && setErr(apiErrorMessage(e)))
        .finally(() => reqId === latest.current && setPending(false))
    }, 250)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [changes, base, mutateAsync])

  const update = (patch: Encounter) => {
    setPending(true)
    setChanges((c) => ({ ...c, ...patch }))
  }
  const delta = out?.delta ?? 0
  const changed = JSON.stringify(changes) !== JSON.stringify(initial)

  return (
    <Panel
      title="What if"
      subtitle="Change the factors that follow-up could influence and see how the estimate moves. Nothing here is saved."
      className="no-print"
    >
      <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_200px]">
        <div className="space-y-4">
          {SLIDERS.map((s) => {
            const val = Number(changes[s.name])
            const orig = Number(initial[s.name])
            return (
              <div key={s.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
                <label htmlFor={`wi-${s.name}`} className="text-sm text-fg-2">{s.label}</label>
                <span className="num text-right text-sm text-fg">
                  {val} <span className="text-muted">{Number(val) === 1 && s.unit.endsWith('s') ? s.unit.slice(0, -1) : s.unit}</span>
                  {val !== orig && <span className="ml-1.5 text-xs text-faint">was {orig}</span>}
                </span>
                <input
                  id={`wi-${s.name}`}
                  type="range"
                  min={s.min}
                  max={Math.max(s.max, orig)}
                  value={val}
                  onChange={(e) => update({ [s.name]: Number(e.target.value) })}
                  className="range col-span-2 w-full"
                />
              </div>
            )
          })}
          <div className="flex items-center justify-between gap-3 pt-1">
            <label htmlFor="wi-a1c" className="text-sm text-fg-2">HbA1c result</label>
            <div className="w-40">
              <Select id="wi-a1c" value={String(changes.A1Cresult)} onChange={(e) => update({ A1Cresult: e.target.value })} className="h-8 text-sm">
                {A1C.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </div>
          </div>
        </div>

        <div className={cn('flex flex-col justify-center border-t border-line pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-8', pending && out && 'opacity-60')} aria-live="polite" aria-busy={pending}>
          {err ? (
            <p className="text-sm text-high-ink">{err}</p>
          ) : out ? (
            <>
              <p className="text-xs text-muted">Scenario estimate</p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="num text-xl text-fg">{pct(out.scenario.probability, 1)}</span>
                {pending && <Loader2 className="size-3.5 animate-spin text-muted" aria-label="Updating" />}
              </div>
              <p className="num mt-1 flex items-center gap-1.5 text-sm text-muted">
                {pct(out.base.probability, 1)} <ArrowRight className="size-3" strokeWidth={1.5} />
                <span className={cn(delta > 0.0005 ? 'text-high-ink' : delta < -0.0005 ? 'text-accent-ink' : 'text-muted')}>
                  {delta >= 0 ? '+' : '−'}{Math.abs(delta * 100).toFixed(1)} pts
                </span>
              </p>
              <div className="mt-3"><RiskBadge tier={out.scenario.risk_tier} size="sm" /></div>
              <Button variant="link" className="mt-4 self-start text-sm" disabled={!changed} onClick={() => update(initial)}>
                Reset to this patient
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted">Calculating…</p>
          )}
        </div>
      </div>
    </Panel>
  )
}
