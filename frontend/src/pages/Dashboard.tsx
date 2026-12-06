import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip } from '@/components/charts/ChartTooltip'
import { Sparkline } from '@/components/charts/Sparkline'
import { ViewAsTable } from '@/components/charts/ViewAsTable'
import { PageHeader } from '@/components/layout/PageHeader'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { Button } from '@/components/ui/Button'
import { Card, Panel } from '@/components/ui/Card'
import { InfoTip } from '@/components/ui/InfoTip'
import { Segmented } from '@/components/ui/Segmented'
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Time, Tr } from '@/components/ui/Table'
import { describeTopDriver } from '@/lib/plainLanguage'
import { useAuth } from '@/lib/authContext'
import { axisProps } from '@/lib/chart'
import { ageLabel, int, longDate, num, pct, relativeTime, shortDate, TIER_META } from '@/lib/format'
import { usePredictions, useSummary } from '@/lib/queries'
import type { RiskTier, Summary } from '@/lib/types'
import { cn } from '@/lib/utils'

const TIERS: RiskTier[] = ['high', 'medium', 'low']

interface Kpi {
  label: string
  definition: string
  value: string
  delta: number | null
  deltaFmt: (d: number) => string
  spark?: number[]
  sub?: ReactNode
}

function previous(cur: Summary, both: Summary | undefined) {
  if (!both) return null
  const n = both.total - cur.total
  if (n < 20) return null // too little earlier data for a meaningful comparison
  const high = (both.by_tier.high - cur.by_tier.high) / n
  const flagged = (both.by_tier.high + both.by_tier.medium - cur.by_tier.high - cur.by_tier.medium) / n
  const mean = (both.mean_probability * both.total - cur.mean_probability * cur.total) / n
  return { n, high, flagged, mean }
}

function Delta({ value, fmt, label }: { value: number | null; fmt: (d: number) => string; label: string }) {
  if (value === null || !Number.isFinite(value)) return <span className="text-xs text-faint">Not enough earlier data to compare</span>
  const flat = Math.abs(value) < 1e-9
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted">
      <Icon className="size-3.5" strokeWidth={1.5} />
      <span className="num text-fg-2">{flat ? '0' : `${value > 0 ? '+' : '−'}${fmt(Math.abs(value))}`}</span>
      <span>{label}</span>
    </span>
  )
}

function KpiStrip({ items, loading }: { items: Kpi[]; loading: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
      {loading
        ? Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-surface p-5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-4 h-7 w-20" />
              <Skeleton className="mt-3 h-3 w-32" />
            </div>
          ))
        : items.map((k) => (
            <div key={k.label} className="flex min-w-0 flex-col bg-surface p-5">
              <div className="flex items-center gap-1.5 text-sm text-muted">
                {k.label}
                <InfoTip side="bottom">{k.definition}</InfoTip>
              </div>
              <div className="mt-2 flex items-end justify-between gap-3">
                <span className="num text-xl text-fg">{k.value}</span>
                {k.spark && <Sparkline values={k.spark} className="mb-1 text-fg-2" />}
              </div>
              <div className="mt-2 min-h-4">{k.sub ?? <Delta value={k.delta} fmt={k.deltaFmt} label="vs previous period" />}</div>
            </div>
          ))}
    </div>
  )
}

export default function Dashboard() {
  const [days, setDays] = useState(30)
  const { data, isLoading, error, refetch } = useSummary(days)
  const both = useSummary(days * 2)
  const recent = usePredictions({ page: 1, size: 200, sort: '-created_at' })
  const { hasRole } = useAuth()
  const navigate = useNavigate()
  const canScore = hasRole('admin', 'clinician')

  const kpis = useMemo<Kpi[]>(() => {
    if (!data) return []
    const prev = previous(data, both.data)
    const daily = data.daily
    const share = (k: (d: (typeof daily)[number]) => number) => daily.map((d) => (d.total ? k(d) / d.total : 0))
    const flaggedNow = data.flagged_rate
    return [
      {
        label: 'Assessments',
        definition: 'Encounters scored in the selected window, from single assessments and batch uploads combined.',
        value: int(data.total),
        delta: prev ? data.total - prev.n : null,
        deltaFmt: (d) => int(d),
        spark: daily.map((d) => d.total),
      },
      {
        label: 'Flagged for follow-up',
        definition: 'Share of assessments at or above the operating threshold (medium or high risk). These patients would be offered follow-up.',
        value: pct(flaggedNow, 1),
        delta: prev?.flagged != null ? flaggedNow - prev.flagged : null,
        deltaFmt: (d) => `${(d * 100).toFixed(1)} pts`,
        spark: share((d) => d.high + d.medium),
      },
      {
        label: 'High-risk share',
        definition: 'Share of assessments in the high tier: predicted risk in the top decile of the model’s out-of-fold predictions.',
        value: pct(data.high_risk_rate, 1),
        delta: prev?.high != null ? data.high_risk_rate - prev.high : null,
        deltaFmt: (d) => `${(d * 100).toFixed(1)} pts`,
        spark: share((d) => d.high),
      },
      {
        label: 'Mean predicted risk',
        definition: 'Average calibrated probability of readmission within 30 days across assessments in the window.',
        value: pct(data.mean_probability, 1),
        delta: prev?.mean != null ? data.mean_probability - prev.mean : null,
        deltaFmt: (d) => `${(d * 100).toFixed(1)} pts`,
      },
    ]
  }, [data, both.data])

  const worklist = useMemo(() => {
    const seen = new Set<string>()
    const out = []
    for (const p of recent.data?.items ?? []) {
      if (p.risk_tier === 'low') continue
      const key = p.patient_ref ?? `#${p.id}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(p)
      if (out.length === 10) break
    }
    return out
  }, [recent.data])

  const window = days === 7 ? 'last 7 days' : days === 30 ? 'last 30 days' : 'last 90 days'

  return (
    <div>
      <PageHeader
        meta={<>{longDate()} · data from the {window}</>}
        title="Overview"
        actions={
          <>
            <Segmented
              ariaLabel="Time window"
              value={days}
              onChange={setDays}
              options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]}
            />
            {canScore && <Button onClick={() => navigate('/assess')}>New assessment</Button>}
          </>
        }
      />

      {error ? (
        <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>
      ) : (
        <div className="space-y-6">
          <KpiStrip items={kpis} loading={isLoading || !data} />

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Panel
              title="Assessments per day"
              subtitle="Stacked by risk tier"
              actions={
                <ul className="flex items-center gap-4 text-xs text-fg-2" aria-label="Key">
                  {TIERS.map((t) => (
                    <li key={t} className="flex items-center gap-1.5">
                      <span className="size-2.5 rounded-[2px]" style={{ background: TIER_META[t].color }} />
                      {TIER_META[t].short}
                    </li>
                  ))}
                </ul>
              }
            >
              {isLoading || !data ? (
                <Skeleton className="h-64" />
              ) : (
                <ViewAsTable columns={['Date', 'High', 'Medium', 'Low']} rows={data.daily.filter((d) => d.total).map((d) => [d.date, d.high, d.medium, d.low])}>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.daily} margin={{ top: 4, right: 16, left: -20, bottom: 0 }} barCategoryGap={days > 30 ? 1 : '22%'}>
                        <CartesianGrid vertical={false} />
                        <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={32} {...axisProps} />
                        <YAxis allowDecimals={false} {...axisProps} />
                        <Tooltip cursor={{ fill: 'var(--hover)' }} content={<ChartTooltip labelFormatter={(l) => shortDate(String(l))} />} />
                        {[...TIERS].reverse().map((t, i) => (
                          <Bar key={t} dataKey={t} name={TIER_META[t].short} stackId="tier" fill={TIER_META[t].color} radius={i === 2 ? [2, 2, 0, 0] : 0} isAnimationActive={false} />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </ViewAsTable>
              )}
            </Panel>

            <Panel title="Risk mix" subtitle={`${data ? int(data.total) : '—'} assessments in the window`}>
              {isLoading || !data ? (
                <Skeleton className="h-48" />
              ) : data.total === 0 ? (
                <EmptyState title="No assessments yet" description="Scores appear here as patients are assessed." />
              ) : (
                <div>
                  <div className="flex h-2.5 overflow-hidden rounded-[3px]" aria-hidden>
                    {TIERS.map((t) => (
                      <div key={t} style={{ width: `${(data.by_tier[t] / data.total) * 100}%`, background: TIER_META[t].color }} />
                    ))}
                  </div>
                  <dl className="mt-4 divide-y divide-line">
                    {TIERS.map((t) => (
                      <div key={t} className="flex items-center justify-between py-2.5">
                        <dt><RiskBadge tier={t} size="sm" /></dt>
                        <dd className="num text-sm text-fg">
                          {int(data.by_tier[t])} <span className="ml-2 inline-block w-12 text-right text-muted">{pct(data.by_tier[t] / data.total, 1)}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {data.active_model && (
                    <div className="mt-5 border-t border-line pt-4">
                      <p className="text-sm font-medium">
                        {data.active_model.display_name} <span className="num font-normal text-muted">{data.active_model.version}</span>
                      </p>
                      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        {[['ROC-AUC', num(data.active_model.roc_auc, 3)], ['PR-AUC', num(data.active_model.pr_auc, 3)], ['Threshold', pct(data.active_model.threshold, 1)]].map(([k, v]) => (
                          <div key={k}>
                            <dt className="text-muted">{k}</dt>
                            <dd className="num mt-0.5 text-sm text-fg">{v}</dd>
                          </div>
                        ))}
                      </dl>
                      <Link to="/models" className="mt-3 inline-flex items-center gap-1 text-sm text-accent-ink hover:underline">
                        Model performance <ArrowRight className="size-3.5" strokeWidth={1.5} />
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Panel
              title="Needs follow-up"
              subtitle="Medium- and high-risk patients, most recent assessment per patient"
              actions={
                <Link to="/history?tier=high" className="inline-flex items-center gap-1 text-sm text-accent-ink hover:underline">
                  All high-risk <ArrowRight className="size-3.5" strokeWidth={1.5} />
                </Link>
              }
            >
              {recent.isLoading ? (
                <Skeleton className="h-56" />
              ) : worklist.length === 0 ? (
                <EmptyState title="Nobody needs follow-up" description="No medium- or high-risk patients have been assessed yet." />
              ) : (
                <TableWrap>
                  <Table>
                    <thead>
                      <tr>
                        <Th>Patient</Th>
                        <Th numeric>Risk</Th>
                        <Th>Tier</Th>
                        <Th className="hidden md:table-cell">Main reason</Th>
                        <Th className="hidden sm:table-cell" numeric>Assessed</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {worklist.map((p) => (
                        <Tr key={p.id} onClick={() => navigate(p.patient_ref ? `/patients/${encodeURIComponent(p.patient_ref)}` : `/history?id=${p.id}`)}>
                          <Td>
                            <p className="num text-sm text-fg">{p.patient_ref ?? `#${p.id}`}</p>
                            <p className="text-xs text-muted">{p.gender ?? '—'}, {ageLabel(p.age)}</p>
                          </Td>
                          <Td numeric className={cn('text-sm', p.risk_tier === 'high' ? 'text-high-ink' : 'text-fg')}>{pct(p.probability, 1)}</Td>
                          <Td><RiskBadge tier={p.risk_tier} size="sm" short /></Td>
                          <Td className="hidden max-w-[300px] truncate text-sm text-fg-2 md:table-cell">{describeTopDriver(p.top_driver) ?? '—'}</Td>
                          <Td numeric className="hidden text-xs text-muted sm:table-cell"><Time iso={p.created_at}>{relativeTime(p.created_at)}</Time></Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </TableWrap>
              )}
            </Panel>

            <Panel title="Common reasons" subtitle="Risk-raising factors that appear most often among recent assessments">
              {isLoading || !data ? (
                <Skeleton className="h-48" />
              ) : data.top_drivers.length === 0 ? (
                <EmptyState title="Nothing to summarise" description="Run an assessment to see common reasons." />
              ) : (
                <ul className="space-y-3">
                  {data.top_drivers.map((d) => {
                    const max = data.top_drivers[0].count
                    return (
                      <li key={d.feature}>
                        <div className="mb-1 flex justify-between gap-2 text-sm">
                          <span className="truncate text-fg-2">{d.label}</span>
                          <span className="num text-muted">{d.count}</span>
                        </div>
                        <div className="h-1 rounded-full bg-sunken">
                          <div className="h-full rounded-full bg-fg-2" style={{ width: `${(d.count / max) * 100}%` }} />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  )
}
