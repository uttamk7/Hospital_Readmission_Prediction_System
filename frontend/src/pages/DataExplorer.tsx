import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip } from '@/components/charts/ChartTooltip'
import { ViewAsTable } from '@/components/charts/ViewAsTable'
import { PageHeader } from '@/components/layout/PageHeader'
import { Card, Panel } from '@/components/ui/Card'
import { Select } from '@/components/ui/Field'
import { ErrorState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Tr } from '@/components/ui/Table'
import { axisProps, niceTicks } from '@/lib/chart'
import { int, pct, pValue } from '@/lib/format'
import { useEda, useLookups } from '@/lib/queries'
import type { Eda, RateRow } from '@/lib/types'

const DIMENSIONS: { key: keyof Eda; label: string; lookup?: string; note?: string }[] = [
  { key: 'by_number_inpatient', label: 'Inpatient admissions in the prior year', note: 'The strongest single signal in the dataset: risk roughly triples from zero to five or more prior admissions.' },
  { key: 'by_number_emergency', label: 'Emergency visits in the prior year' },
  { key: 'by_age', label: 'Age band' },
  { key: 'by_time_in_hospital', label: 'Length of stay (days)' },
  { key: 'by_num_medications', label: 'Medications during the stay' },
  { key: 'by_discharge', label: 'Discharge destination', lookup: 'discharge_disposition_id' },
  { key: 'by_admission_type', label: 'Admission type', lookup: 'admission_type_id' },
  { key: 'by_admission_source', label: 'Admission source', lookup: 'admission_source_id' },
  { key: 'by_primary_diagnosis', label: 'Primary diagnosis group' },
  { key: 'by_a1c', label: 'HbA1c result', note: 'Strack et al. (2014) associated measuring HbA1c with lower readmission.' },
  { key: 'by_max_glu_serum', label: 'Glucose serum result' },
  { key: 'by_insulin', label: 'Insulin at discharge' },
  { key: 'by_change', label: 'Diabetes medication changed' },
  { key: 'by_diabetes_med', label: 'On diabetes medication' },
  { key: 'by_race', label: 'Race' },
  { key: 'by_gender', label: 'Gender' },
]

const SHORT: Record<string, string> = {
  time_in_hospital: 'Stay', num_lab_procedures: 'Labs', num_procedures: 'Procs', num_medications: 'Meds', number_outpatient: 'Outpt',
  number_emergency: 'ED', number_inpatient: 'Inpt', number_diagnoses: 'Dx', age_num: 'Age', total_visits: 'Visits', n_med_changes: 'ΔMeds', n_meds_active: 'DM meds',
}

function corrStyle(v: number): React.CSSProperties {
  const a = Math.min(1, Math.abs(v))
  const base = v >= 0 ? 'var(--accent)' : 'var(--high)'
  return { background: `color-mix(in srgb, ${base} ${Math.round(a * 70)}%, transparent)`, color: a > 0.55 ? 'var(--surface)' : 'var(--fg-2)' }
}

const OUTCOME: Record<string, string> = { NO: 'Not readmitted', '>30': 'Readmitted after 30 days', '<30': 'Readmitted within 30 days' }

export default function DataExplorer() {
  const { data, isLoading, error, refetch } = useEda()
  const { data: lookups } = useLookups()
  const [dim, setDim] = useState<keyof Eda>('by_number_inpatient')
  const meta = DIMENSIONS.find((d) => d.key === dim)!

  const rows = useMemo(() => {
    const raw = (data?.[dim] as RateRow[] | undefined) ?? []
    return raw.map((r) => {
      let label = r.label
      if (meta.lookup && lookups && /^\d+(\.0)?$/.test(r.group)) {
        const id = String(parseInt(r.group, 10))
        label = lookups[meta.lookup]?.[id]?.replace('Discharged/transferred to ', 'To ').replace('Discharged to ', '') ?? label
      }
      if (label === 'nan' || label === 'Missing') label = 'Not recorded'
      label = label.replace(/^\[(\d+)-(\d+)\)$/, '$1–$2')
      return { ...r, label: label.length > 34 ? `${label.slice(0, 32)}…` : label, fullLabel: label }
    })
  }, [data, dim, lookups, meta.lookup])

  if (error) return <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>
  if (isLoading || !data) return <LoadingBlock rows={12} className="max-w-xl" />

  const o = data.overview
  const base = o.positive_rate
  const horizontal = rows.some((r) => r.label.length > 10) || rows.length > 10
  const ticks = niceTicks(Math.max(base, ...rows.map((r) => r.readmit_rate)))
  const top = ticks[ticks.length - 1]

  return (
    <div>
      <PageHeader title="Data" description={`The training data: inpatient encounters of diabetic patients at 130 US hospitals, ${o.years}, after excluding deaths, hospice discharges and invalid records.`} />
      <div className="space-y-8">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line xl:grid-cols-4">
          {[
            ['Encounters', int(o.encounters), `of ${int(o.raw_encounters)} before exclusions`],
            ['Patients', int(o.patients), `${int(o.raw_patients)} in the raw data`],
            ['Readmitted within 30 days', pct(base, 1), 'the positive class'],
            ['Hospitals', String(o.hospitals), `${o.raw_columns} raw columns`],
          ].map(([k, v, s]) => (
            <div key={k} className="bg-surface p-5">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="num mt-2 text-xl">{v}</dd>
              <dd className="mt-1 text-sm text-fg-2">{s}</dd>
            </div>
          ))}
        </dl>

        <Panel
          title="30-day readmission rate by group"
          subtitle={meta.note ?? 'Groups with fewer than 30 encounters are hidden.'}
          actions={
            <Select aria-label="Group by" value={dim} onChange={(e) => setDim(e.target.value as keyof Eda)} className="h-8 w-72 text-sm">
              {DIMENSIONS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </Select>
          }
          footnote={<>The dashed line is the overall rate, <span className="num">{pct(base, 1)}</span>. Bars above it are drawn darker.</>}
        >
          <ViewAsTable columns={['Group', 'Encounters', 'Readmission rate']} rows={rows.map((r) => [r.fullLabel, int(r.n), pct(r.readmit_rate, 1)])}>
            <div style={{ height: horizontal ? rows.length * 30 + 48 : 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={rows} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 16, right: 48, left: horizontal ? 0 : -8, bottom: 4 }} barCategoryGap={horizontal ? 6 : '28%'}>
                  <CartesianGrid vertical={horizontal} horizontal={!horizontal} />
                  {horizontal ? (
                    <>
                      <XAxis type="number" domain={[0, top]} ticks={ticks} tickFormatter={(v) => `${Math.round(v * 100)}%`} {...axisProps} />
                      <YAxis type="category" dataKey="label" width={210} interval={0} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--fg-2)', className: 'tick-cat' }} />
                      <ReferenceLine x={base} stroke="var(--fg)" strokeDasharray="3 3" />
                    </>
                  ) : (
                    <>
                      <XAxis dataKey="label" interval={0} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--fg-2)', className: 'tick-cat' }} />
                      <YAxis domain={[0, top]} ticks={ticks} tickFormatter={(v) => `${Math.round(v * 100)}%`} {...axisProps} />
                      <ReferenceLine y={base} stroke="var(--fg)" strokeDasharray="3 3" label={{ value: `Overall ${pct(base, 1)}`, position: 'insideBottomLeft', fontSize: 11, fill: 'var(--fg-2)', dy: -4 }} />
                    </>
                  )}
                  <Tooltip cursor={{ fill: 'var(--hover)' }} content={<ChartTooltip valueFormatter={(v) => pct(v, 1)} />} />
                  <Bar dataKey="readmit_rate" name="Readmission rate" radius={horizontal ? [0, 2, 2, 0] : [2, 2, 0, 0]} maxBarSize={44} isAnimationActive={false}>
                    {rows.map((r, i) => (
                      <Cell key={i} fill={r.readmit_rate > base ? 'var(--fg-2)' : 'var(--line-strong)'} />
                    ))}
                    <LabelList dataKey="readmit_rate" position={horizontal ? 'right' : 'top'} formatter={(v: unknown) => pct(Number(v), 1)} style={{ fontSize: 11, fill: 'var(--muted)', fontFamily: 'var(--font-mono)' }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ViewAsTable>
        </Panel>

        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Outcome" subtitle="The raw three-way label, before readmission within 30 days is made the positive class">
            <ul className="space-y-4">
              {data.class_balance_3way.map((c) => (
                <li key={c.label}>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span className="text-fg-2">{OUTCOME[c.label] ?? c.label}</span>
                    <span className="num text-fg">{int(c.n)} <span className="ml-2 inline-block w-12 text-right text-muted">{pct(c.rate, 1)}</span></span>
                  </div>
                  <div className="h-1.5 rounded-full bg-sunken">
                    <div className="h-full rounded-full" style={{ width: `${c.rate * 100}%`, background: c.label === '<30' ? 'var(--high)' : 'var(--fg-2)' }} />
                  </div>
                </li>
              ))}
            </ul>
            <h3 className="mt-8 mb-3 text-sm font-medium">Encounters per patient</h3>
            <div className="flex items-end gap-3">
              {data.encounters_per_patient.map((e) => {
                const max = data.encounters_per_patient[0].patients
                return (
                  <div key={e.encounters} className="flex flex-1 flex-col items-center gap-1.5">
                    <span className="num text-xs text-muted">{int(e.patients)}</span>
                    <div className="w-full rounded-t-[2px] bg-fg-2" style={{ height: `${Math.max(3, (e.patients / max) * 96)}px` }} />
                    <span className="num text-xs text-fg-2">{e.encounters}</span>
                  </div>
                )
              })}
            </div>
            <p className="mt-3 text-xs text-muted">Because patients repeat, train/test splits and cross-validation folds are grouped by patient.</p>
          </Panel>

          <Panel title="Missing values" subtitle="Share of raw rows recorded as “?”">
            <ul className="space-y-3">
              {data.missingness.map((m) => (
                <li key={m.column}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="num text-fg-2">{m.column}</span>
                    <span className="num text-muted">{pct(m.missing_rate, 1)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-sunken">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(m.missing_rate * 100, 0.5)}%`, background: m.missing_rate > 0.4 ? 'var(--high)' : 'var(--fg-2)' }} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs leading-relaxed text-muted">Weight (97% missing) and payer code are dropped. Admitting specialty keeps “not recorded” as its own category, because missingness itself carries information.</p>
          </Panel>
        </div>

        <Panel title="Correlation between numeric features" subtitle="Pearson r. Teal is positive, red is negative; stronger colour means a stronger correlation.">
          <div className="overflow-x-auto">
            <div className="inline-grid min-w-full gap-px text-xs" style={{ gridTemplateColumns: `64px repeat(${data.correlation.features.length}, minmax(38px, 1fr))` }}>
              <div />
              {data.correlation.features.map((f) => <div key={f} className="truncate pb-1.5 text-center text-muted" title={f}>{SHORT[f] ?? f}</div>)}
              {data.correlation.matrix.map((row, i) => (
                <div key={i} className="contents">
                  <div className="truncate pr-2 text-right leading-8 text-muted" title={data.correlation.features[i]}>{SHORT[data.correlation.features[i]] ?? data.correlation.features[i]}</div>
                  {row.map((v, j) => (
                    <div key={j} className="num grid h-8 place-items-center text-[11px]" style={i === j ? { background: 'var(--sunken)' } : corrStyle(v)} title={`${data.correlation.features[i]} × ${data.correlation.features[j]}: ${v.toFixed(2)}`}>
                      {i === j ? '' : v.toFixed(2)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </Panel>

        <Panel
          variant="plain"
          title="Association with readmission, one feature at a time"
          footnote="Mann-Whitney U for numeric features and chi-square for categorical ones, on the full cohort. With about 100,000 rows almost everything is significant, so the effect size (difference in means, or Cramér’s V) is the more useful column."
        >
          <TableWrap className="mx-0 max-h-[480px] overflow-y-auto px-0">
            <Table className="text-sm">
              <thead><tr><Th>Feature</Th><Th>Test</Th><Th>Effect size</Th><Th numeric>p-value</Th></tr></thead>
              <tbody>
                {[...data.univariate_tests].sort((x, y) => x.p_value - y.p_value).map((t) => (
                  <Tr key={t.feature + t.test}>
                    <Td className="num text-fg">{t.feature}</Td>
                    <Td className="text-fg-2">{t.test}</Td>
                    <Td className="text-fg-2">
                      {t.cramers_v !== undefined ? <>Cramér’s V <span className="num">{t.cramers_v.toFixed(3)}</span></> : <>Mean <span className="num">{t.mean_readmitted?.toFixed(2)}</span> vs <span className="num">{t.mean_not_readmitted?.toFixed(2)}</span></>}
                    </Td>
                    <Td numeric className="text-fg-2">{pValue(t.p_value)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Panel>
      </div>
    </div>
  )
}
