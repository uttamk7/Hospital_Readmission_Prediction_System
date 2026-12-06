import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip } from '@/components/charts/ChartTooltip'
import { PageHeader } from '@/components/layout/PageHeader'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { Button } from '@/components/ui/Button'
import { Card, Panel } from '@/components/ui/Card'
import { ErrorState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Time, Tr } from '@/components/ui/Table'
import { PredictionDrawer } from '@/features/PredictionDrawer'
import { useAuth } from '@/lib/authContext'
import { axisProps, niceTicks } from '@/lib/chart'
import { ageLabel, dateTime, pct, relativeTime, shortDate } from '@/lib/format'
import { useModels, usePatient } from '@/lib/queries'

export default function PatientDetail() {
  const { ref } = useParams()
  const { data, isLoading, error, refetch } = usePatient(ref)
  const models = useModels()
  const [selected, setSelected] = useState<number | null>(null)
  const { hasRole } = useAuth()
  const active = models.data?.find((m) => m.is_active)
  const lowMax = active?.risk_tiers.low_max ?? active?.threshold ?? 0.11
  const highMin = active?.risk_tiers.high_min ?? 0.2

  if (isLoading) return <LoadingBlock rows={10} className="max-w-xl" />
  if (error || !data) return <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>

  const latest = data.predictions[data.predictions.length - 1]
  const series = data.predictions.map((p) => ({ date: p.created_at, risk: p.probability }))
  const ticks = niceTicks(Math.max(highMin * 1.3, ...series.map((s) => s.risk)) * 1.05)
  const yMax = ticks[ticks.length - 1]
  const peak = Math.max(...data.predictions.map((p) => p.probability), 0)

  return (
    <div>
      <PageHeader
        meta={<Link to="/patients" className="hover:text-fg">← All patients</Link>}
        title={<span className="num font-sans text-xl font-medium tracking-tight sm:text-2xl">{data.patient_ref}</span>}
        description={`${data.gender ?? 'Gender not recorded'}, aged ${ageLabel(data.age_bracket)}. First assessed ${dateTime(data.created_at)}.`}
        actions={hasRole('admin', 'clinician') && (
          <Link to="/assess"><Button>New assessment</Button></Link>
        )}
      />

      <dl className="mb-6 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
        <div className="bg-surface p-5">
          <dt className="text-sm text-muted">Latest estimate</dt>
          <dd className="mt-2 flex items-center gap-3"><span className="num text-xl">{latest ? pct(latest.probability, 1) : '—'}</span>{latest && <RiskBadge tier={latest.risk_tier} size="sm" />}</dd>
        </div>
        <div className="bg-surface p-5">
          <dt className="text-sm text-muted">Assessments</dt>
          <dd className="mt-2"><span className="num text-xl">{data.predictions.length}</span> <span className="ml-2 text-sm text-muted">{latest ? `last ${relativeTime(latest.created_at)}` : ''}</span></dd>
        </div>
        <div className="bg-surface p-5">
          <dt className="text-sm text-muted">Highest estimate on record</dt>
          <dd className="num mt-2 text-xl">{pct(peak, 1)}</dd>
        </div>
      </dl>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title="Risk over time" subtitle="Shaded bands show the active model’s tiers">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 8, right: 56, left: -8, bottom: 4 }}>
                <ReferenceArea y1={0} y2={lowMax} fill="var(--low)" fillOpacity={0.07} ifOverflow="hidden" />
                <ReferenceArea y1={lowMax} y2={highMin} fill="var(--med)" fillOpacity={0.08} ifOverflow="hidden" />
                <ReferenceArea y1={highMin} y2={yMax} fill="var(--high)" fillOpacity={0.07} ifOverflow="hidden" />
                <CartesianGrid vertical={false} />
                <ReferenceLine y={lowMax} stroke="var(--muted)" strokeDasharray="3 3" label={{ value: `Threshold ${pct(lowMax, 1)}`, position: 'right', fontSize: 11, fill: 'var(--muted)' }} />
                <ReferenceLine y={highMin} stroke="var(--muted)" strokeDasharray="3 3" label={{ value: `High ${pct(highMin, 1)}`, position: 'right', fontSize: 11, fill: 'var(--muted)' }} />
                <XAxis dataKey="date" tickFormatter={shortDate} {...axisProps} minTickGap={28} />
                <YAxis domain={[0, yMax]} ticks={ticks} tickFormatter={(v) => `${Math.round(v * 100)}%`} {...axisProps} />
                <Tooltip content={<ChartTooltip labelFormatter={(l) => dateTime(String(l))} valueFormatter={(v) => pct(v, 1)} />} />
                <Line type="linear" dataKey="risk" name="Estimated risk" stroke="var(--fg)" strokeWidth={1.5} dot={{ r: 3, fill: 'var(--surface)', stroke: 'var(--fg)', strokeWidth: 1.5 }} activeDot={{ r: 4 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title="Assessments" subtitle="Select one to see its explanation">
          <TableWrap>
            <Table>
              <thead><tr><Th>Assessed</Th><Th numeric>Risk</Th><Th>Tier</Th><Th className="hidden sm:table-cell">Model</Th></tr></thead>
              <tbody>
                {[...data.predictions].reverse().map((p) => (
                  <Tr key={p.id} onClick={() => setSelected(p.id)}>
                    <Td className="text-sm text-fg-2"><Time iso={p.created_at}>{dateTime(p.created_at)}</Time></Td>
                    <Td numeric className="text-sm">{pct(p.probability, 1)}</Td>
                    <Td><RiskBadge tier={p.risk_tier} size="sm" short /></Td>
                    <Td className="hidden text-sm text-fg-2 sm:table-cell">{p.model.display_name} <span className="num text-muted">{p.model.version}</span></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Panel>
      </div>
      <PredictionDrawer id={selected} onClose={() => setSelected(null)} />
    </div>
  )
}
