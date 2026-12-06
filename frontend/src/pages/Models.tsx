import { useQueries } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { ChartTooltip } from '@/components/charts/ChartTooltip'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, Panel } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { Segmented } from '@/components/ui/Segmented'
import { ErrorState, LoadingBlock, Skeleton } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Tr } from '@/components/ui/Table'
import { Tabs } from '@/components/ui/Tabs'
import { ExperimentsPanel } from '@/features/ExperimentsPanel'
import { api, apiErrorMessage } from '@/lib/api'
import { useAuth } from '@/lib/authContext'
import { axisProps, niceTicks, UNIT_TICKS } from '@/lib/chart'
import { ci, int, MODEL_FAMILY, MODEL_SHORT, modelColor, num, pct, pValue } from '@/lib/format'
import { useActivateModel, useComparison, useModelCard, useModels, useThresholds } from '@/lib/queries'
import type { CompareRow, Curves } from '@/lib/types'
import { cn } from '@/lib/utils'

type ChartTab = 'roc' | 'pr' | 'cal' | 'cv'

const axisTitle = (value: string, axis: 'x' | 'y') =>
  axis === 'x'
    ? { value, position: 'insideBottom' as const, offset: -14, fontSize: 12, fill: 'var(--muted)' }
    : { value, angle: -90, position: 'insideLeft' as const, offset: 18, fontSize: 12, fill: 'var(--muted)', style: { textAnchor: 'middle' as const } }

function ModelKey({ rows, metric }: { rows: CompareRow[]; metric?: (r: CompareRow) => string }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Models">
      {rows.map((r) => (
        <li key={r.name} className="flex items-center gap-2 text-fg-2">
          <span className="h-0.5 w-4 rounded-full" style={{ background: modelColor(r.name) }} />
          {r.display_name}
          {metric && <span className="num text-muted">{metric(r)}</span>}
        </li>
      ))}
    </ul>
  )
}

function CurveChart({ rows, curves, tab, calRaw }: { rows: CompareRow[]; curves: Record<number, Curves | undefined>; tab: Exclude<ChartTab, 'cv'>; calRaw: boolean }) {
  const series = rows
    .filter((r) => r.id && curves[r.id])
    .map((r) => {
      const c = curves[r.id!]!
      const data =
        tab === 'roc'
          ? c.roc.map((p) => ({ x: p.fpr, y: p.tpr }))
          : tab === 'pr'
            ? c.pr.map((p) => ({ x: p.recall, y: p.precision })).sort((a, b) => a.x - b.x)
            : (calRaw ? c.calibration_raw : c.calibration).map((p) => ({ x: p.mean_predicted, y: p.observed_rate }))
      return { r, data, base: c.base_rate }
    })
  if (!series.length) return <Skeleton className="h-80" />
  const calTicks = niceTicks(Math.max(...series.flatMap((s) => s.data.flatMap((d) => [d.x, d.y]))))
  const ticks = tab === 'cal' ? calTicks : UNIT_TICKS
  const top = ticks[ticks.length - 1]
  const [xt, yt] = {
    roc: ['False positive rate (1 − specificity)', 'True positive rate (sensitivity)'],
    pr: ['Recall (sensitivity)', 'Precision (positive predictive value)'],
    cal: ['Predicted probability', 'Observed readmission rate'],
  }[tab]
  const fmt = (v: number) => (tab === 'cal' ? `${Math.round(v * 100)}%` : v.toFixed(1))
  return (
    <div className="h-[340px] sm:h-[380px]">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart margin={{ top: 12, right: 24, left: 8, bottom: 24 }}>
          <CartesianGrid />
          <XAxis type="number" dataKey="x" domain={[0, top]} ticks={ticks} tickFormatter={fmt} label={axisTitle(xt, 'x')} {...axisProps} />
          <YAxis type="number" dataKey="y" domain={[0, top]} ticks={ticks} tickFormatter={fmt} label={axisTitle(yt, 'y')} {...axisProps} />
          <Tooltip content={<ChartTooltip labelFormatter={(l) => `${xt.split(' (')[0]} ${tab === 'cal' ? pct(Number(l), 1) : Number(l).toFixed(3)}`} valueFormatter={(v) => (tab === 'cal' ? pct(v, 1) : v.toFixed(3))} />} />
          {tab === 'roc' && (
            <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--faint)" strokeDasharray="4 4" label={{ value: 'Chance (AUC 0.5)', position: 'insideBottomRight', fontSize: 11, fill: 'var(--muted)', dy: -40, dx: -40 }} />
          )}
          {tab === 'cal' && (
            <ReferenceLine segment={[{ x: 0, y: 0 }, { x: top, y: top }]} stroke="var(--faint)" strokeDasharray="4 4" label={{ value: 'Perfect calibration', position: 'insideTopLeft', fontSize: 11, fill: 'var(--muted)', dx: 60, dy: 40 }} />
          )}
          {tab === 'pr' && (
            <ReferenceLine y={series[0].base} stroke="var(--faint)" strokeDasharray="4 4" label={{ value: `Base rate ${pct(series[0].base, 1)}`, position: 'insideTopRight', fontSize: 11, fill: 'var(--muted)' }} />
          )}
          {series.map(({ r, data }) => (
            <Line
              key={r.name}
              data={data}
              dataKey="y"
              name={r.display_name}
              stroke={modelColor(r.name)}
              strokeWidth={1.5}
              dot={tab === 'cal' ? { r: 2.5, fill: modelColor(r.name), strokeWidth: 0 } : false}
              activeDot={{ r: 3 }}
              type="linear"
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

function CvChart({ rows }: { rows: CompareRow[] }) {
  const models = useModels()
  const byName = Object.fromEntries((models.data ?? []).map((m) => [`${m.name}:${m.version}`, m]))
  const data = Array.from({ length: 5 }, (_, i) => {
    const o: Record<string, number | string> = { fold: `Fold ${i + 1}` }
    for (const r of rows) {
      const fold = byName[`${r.name}:${r.version}`]?.cv.fold_roc_auc?.[i]
      if (fold !== undefined) o[r.display_name] = +fold.toFixed(4)
    }
    return o
  })
  const all = data.flatMap((d) => Object.values(d).filter((v): v is number => typeof v === 'number'))
  const lo = all.length ? Math.floor((Math.min(...all) - 0.01) * 100) / 100 : 0.5
  const hi = all.length ? Math.ceil((Math.max(...all) + 0.005) * 100) / 100 : 1
  return (
    <div className="h-[340px] sm:h-[380px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 24, left: 8, bottom: 24 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey="fold" {...axisProps} tick={{ fontSize: 12, className: 'tick-cat' }} />
          <YAxis domain={[lo, hi]} tickFormatter={(v) => Number(v).toFixed(2)} label={axisTitle('ROC-AUC', 'y')} {...axisProps} />
          <Tooltip cursor={{ fill: 'var(--hover)' }} content={<ChartTooltip valueFormatter={(v) => v.toFixed(3)} />} />
          {rows.map((r) => <Bar key={r.name} dataKey={r.display_name} fill={modelColor(r.name)} radius={[2, 2, 0, 0]} maxBarSize={22} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function ThresholdExplorer({ rows }: { rows: CompareRow[] }) {
  const withId = rows.filter((r) => r.id)
  const [modelName, setModelName] = useState(withId.find((r) => r.is_active)?.name ?? withId[0]?.name)
  const row = withId.find((r) => r.name === modelName) ?? withId[0]
  const { data: table, isLoading } = useThresholds(row?.id)
  const [t, setT] = useState<number | null>(null)
  const current = t ?? Math.round((row?.threshold ?? 0.1) * 100) / 100
  const m = table?.find((x) => Math.abs(x.threshold - current) < 0.0001) ?? table?.[0]
  const chart = useMemo(
    () => (table ?? []).filter((r) => r.threshold <= 0.5).map((r) => ({ ...r, precision: r.tp + r.fp > 0 ? r.precision : null })),
    [table],
  )
  const lines = [
    { key: 'recall', name: 'Recall', color: 'var(--m-random_forest)' },
    { key: 'precision', name: 'Precision', color: 'var(--m-grad_boost)' },
    { key: 'specificity', name: 'Specificity', color: 'var(--m-logreg)' },
    { key: 'flagged_rate', name: 'Share flagged', color: 'var(--muted)', dash: '4 3' },
  ]

  return (
    <Panel
      title="Threshold explorer"
      subtitle="Move the operating point to trade sensitivity against follow-up workload. Held-out test set."
      actions={<Segmented size="sm" ariaLabel="Model" value={row?.name ?? ''} onChange={(v) => { setModelName(v); setT(null) }} options={withId.map((r) => ({ value: r.name, label: MODEL_SHORT[r.name] ?? r.display_name }))} />}
    >
      {isLoading || !table || !m || !row ? (
        <LoadingBlock rows={6} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
          <div className="space-y-6">
            <div>
              <div className="flex items-baseline justify-between">
                <label htmlFor="thr" className="text-sm text-fg-2">Decision threshold</label>
                <span className="num text-lg text-fg">{pct(current, 0)}</span>
              </div>
              <input id="thr" type="range" min={0.01} max={0.5} step={0.01} value={current} onChange={(e) => setT(Number(e.target.value))} className="range mt-1 w-full" />
              <div className="flex justify-between text-xs text-muted">
                <span className="num">1%</span>
                <button type="button" className="text-accent-ink hover:underline disabled:text-faint disabled:no-underline" disabled={t === null} onClick={() => setT(null)}>
                  Reset to chosen {pct(row.threshold, 1)}
                </button>
                <span className="num">50%</span>
              </div>
            </div>

            <table className="w-full border-collapse text-sm" aria-label="Confusion matrix">
              <thead>
                <tr className="text-xs text-muted">
                  <th className="pb-1.5 text-left font-normal">Actual</th>
                  <th className="pb-1.5 text-right font-normal">Flagged</th>
                  <th className="pb-1.5 text-right font-normal">Not flagged</th>
                </tr>
              </thead>
              <tbody className="num">
                <tr className="border-t border-line">
                  <th className="py-2 text-left font-sans text-xs font-normal text-muted">Readmitted</th>
                  <td className="py-2 text-right text-fg">{int(m.tp)}</td>
                  <td className="py-2 text-right text-high-ink">{int(m.fn)}</td>
                </tr>
                <tr className="border-t border-b border-line">
                  <th className="py-2 text-left font-sans text-xs font-normal text-muted">Not readmitted</th>
                  <td className="py-2 text-right text-med-ink">{int(m.fp)}</td>
                  <td className="py-2 text-right text-fg">{int(m.tn)}</td>
                </tr>
              </tbody>
            </table>

            <dl className="grid grid-cols-3 gap-x-4 gap-y-3 text-sm">
              {[['Recall', pct(m.recall, 1)], ['Precision', pct(m.precision, 1)], ['Specificity', pct(m.specificity, 1)], ['F1', num(m.f1, 3)], ['NPV', pct(m.npv, 1)], ['Flagged', pct(m.flagged_rate, 1)]].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="num mt-0.5 text-fg">{v}</dd>
                </div>
              ))}
            </dl>

            <p className="border-l-2 border-accent pl-3 text-sm leading-relaxed text-fg-2">
              For every 1,000 discharges, this threshold flags <span className="num text-fg">{int(m.flagged_rate * 1000)}</span> patients for follow-up and catches{' '}
              <span className="num text-fg">{pct(m.recall)}</span> of those who come back within 30 days. About 1 in{' '}
              <span className="num text-fg">{m.precision > 0 ? Math.round(1 / m.precision) : '—'}</span> flagged patients is readmitted.
            </p>
          </div>
          <div className="min-w-0">
            <ul className="mb-2 flex flex-wrap justify-end gap-x-4 gap-y-1 text-xs text-fg-2" aria-label="Lines">
              {lines.map((l) => (
                <li key={l.key} className="flex items-center gap-1.5">
                  <span className="w-3.5 border-t-[1.5px]" style={{ borderColor: l.color, borderStyle: l.dash ? 'dashed' : 'solid' }} />
                  {l.name}
                </li>
              ))}
            </ul>
            <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ top: 22, right: 16, left: 0, bottom: 24 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="threshold" type="number" domain={[0, 0.5]} ticks={[0, 0.1, 0.2, 0.3, 0.4, 0.5]} tickFormatter={(v) => `${Math.round(v * 100)}%`} label={axisTitle('Decision threshold', 'x')} {...axisProps} />
                <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} {...axisProps} />
                <Tooltip content={<ChartTooltip labelFormatter={(l) => `Threshold ${pct(Number(l))}`} valueFormatter={(v) => pct(v, 1)} />} />
                <ReferenceLine x={current} stroke="var(--fg)" strokeWidth={1} label={{ value: `Threshold ${pct(current, 0)}`, position: 'top', fontSize: 11, fill: 'var(--fg)' }} />
                {lines.map((l) => (
                  <Line key={l.key} dataKey={l.key} name={l.name} stroke={l.color} strokeWidth={1.5} strokeDasharray={l.dash} dot={false} isAnimationActive={false} connectNulls={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </Panel>
  )
}

function CardDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data, isLoading } = useModelCard(id)
  const card = data as Record<string, unknown> | undefined
  const sections: [string, unknown][] = card
    ? [
        ['Algorithm', card.algorithm],
        ['Intended use', card.intended_use],
        ['Hyperparameters', card.hyperparameters],
        ['Search', card.search],
        ['Calibration', card.calibration],
        ['Threshold', { value: card.threshold, strategy: card.threshold_strategy, rationale: card.threshold_rationale }],
        ['Risk tiers', card.risk_tiers],
        ['Limitations', card.limitations],
        ['Data split', (card.dataset as Record<string, unknown>)?.split],
        ['Environment', card.environment],
      ]
    : []
  return (
    <Modal open={id !== null} onClose={onClose} variant="drawer" title={card ? `${card.display_name} ${card.version}` : 'Model card'} subtitle={card ? `Training run ${card.run_id}` : undefined}>
      {isLoading || !card ? (
        <LoadingBlock rows={10} />
      ) : (
        <div className="space-y-6">
          {sections.map(([title, value]) => (
            <section key={title}>
              <h3 className="mb-1.5 text-sm font-semibold">{title}</h3>
              {typeof value === 'string' ? (
                <p className="text-sm leading-relaxed text-fg-2">{value}</p>
              ) : Array.isArray(value) ? (
                <ul className="list-disc space-y-1 pl-5 text-sm text-fg-2">{value.map((v, i) => <li key={i}>{String(v)}</li>)}</ul>
              ) : value && typeof value === 'object' ? (
                <dl className="divide-y divide-line border-y border-line text-sm">
                  {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
                    <div key={k} className="flex min-w-0 justify-between gap-4 py-1.5">
                      <dt className="shrink-0 text-muted">{k.replace(/_/g, ' ')}</dt>
                      <dd className="num truncate text-right text-fg" title={String(v)}>{typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(4)) : String(v)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-muted">—</p>
              )}
            </section>
          ))}
        </div>
      )}
    </Modal>
  )
}

const CORE_MODELS = ['logreg', 'random_forest', 'grad_boost']

export default function Models() {
  const { data: comp, isLoading, error, refetch } = useComparison()
  const { hasRole } = useAuth()
  const activate = useActivateModel()
  const [tab, setTab] = useState<ChartTab>('roc')
  const [calRaw, setCalRaw] = useState(false)
  const [cardId, setCardId] = useState<number | null>(null)
  const allRows = useMemo(() => [...(comp?.models ?? [])].sort((a, b) => b.cv_roc_auc_mean - a.cv_roc_auc_mean), [comp])
  const [curveSet, setCurveSet] = useState<'all' | 'core'>('all')
  const [allPairs, setAllPairs] = useState(false)
  const rows = allRows
  const curveRows = useMemo(() => (curveSet === 'core' ? allRows.filter((r) => CORE_MODELS.includes(r.name)) : allRows), [allRows, curveSet])

  const curveQs = useQueries({
    queries: rows.filter((r) => r.id).map((r) => ({
      queryKey: ['models', r.id, 'curves'],
      queryFn: async () => (await api.get<Curves>(`/models/${r.id}/curves`)).data,
      staleTime: Infinity,
    })),
  })
  const curves: Record<number, Curves | undefined> = {}
  rows.filter((r) => r.id).forEach((r, i) => (curves[r.id!] = curveQs[i]?.data))

  const best = (key: 'roc_auc' | 'pr_auc' | 'brier' | 'recall' | 'f1' | 'lift_top_decile') => {
    const vals = rows.map((r) => r.test[key])
    return key === 'brier' ? Math.min(...vals) : Math.max(...vals)
  }

  const onActivate = async (r: CompareRow) => {
    if (!r.id) return
    try {
      await activate.mutateAsync(r.id)
      toast.success(`${r.display_name} ${r.version} now serves predictions`)
      refetch()
    } catch (e) {
      toast.error(apiErrorMessage(e))
    }
  }

  if (error) return <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>
  const recommended = rows.find((r) => r.name === comp?.recommended.name)

  return (
    <div>
      <PageHeader
        title="Model performance"
        description="The brief’s three models (logistic regression, random forest, gradient boosting) alongside XGBoost, CatBoost, two deep-learning models and a stacked ensemble. Each is tuned with patient-grouped five-fold cross-validation and evaluated once on a held-out set of patients no model saw."
      />
      {isLoading || !comp ? (
        <div className="space-y-6"><Skeleton className="h-24" /><Skeleton className="h-72" /></div>
      ) : (
        <div className="space-y-8">
          <dl className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-[1.4fr_1fr_1fr]">
            <div className="bg-surface p-5">
              <dt className="text-sm text-muted">Recommended</dt>
              <dd className="mt-1.5 text-md font-medium">
                {recommended?.display_name} <span className="num font-normal text-muted">{comp.recommended.version}</span>
              </dd>
              <dd className="mt-1 text-sm text-fg-2">Highest mean cross-validated ROC-AUC. The test set was not used to choose.</dd>
            </div>
            <div className="bg-surface p-5">
              <dt className="text-sm text-muted">Held-out test set</dt>
              <dd className="num mt-1.5 text-lg">{int(Number(comp.split.n_test))}</dd>
              <dd className="mt-0.5 text-sm text-fg-2">encounters from <span className="num">{int(Number(comp.split.test_patients))}</span> patients</dd>
            </div>
            <div className="bg-surface p-5">
              <dt className="text-sm text-muted">Readmitted within 30 days</dt>
              <dd className="num mt-1.5 text-lg">{pct(Number(comp.split.positive_rate_test), 1)}</dd>
              <dd className="mt-0.5 text-sm text-fg-2">of test encounters (the base rate)</dd>
            </div>
          </dl>

          <Panel
            title="Test-set metrics"
            subtitle="Sorted by cross-validated ROC-AUC, the selection criterion. Point estimates with 95% bootstrap intervals; bold marks the best value in each column. Select a model’s name for its model card."
            footnote={
              <>
                Intervals come from 1,000 bootstrap resamples of test encounters. Recall, precision and F1 are at each model’s own threshold, chosen by Youden’s J on out-of-fold training predictions, never on the test set. “Raw” Brier is before calibration. Accuracy is not shown: predicting “no readmission” for everyone would already score {pct(1 - Number(comp.split.positive_rate_test), 1)}.
              </>
            }
          >
            <TableWrap>
              <Table className="text-sm">
                <thead>
                  <tr>
                    <Th>Model</Th>
                    <Th numeric>CV ROC-AUC</Th>
                    <Th numeric>Test ROC-AUC</Th>
                    <Th numeric>PR-AUC</Th>
                    <Th numeric>Brier</Th>
                    <Th numeric>Recall</Th>
                    <Th numeric>Precision</Th>
                    <Th numeric>F1</Th>
                    <Th numeric>Lift, top 10%</Th>
                    {hasRole('admin') && <Th className="text-right"><span className="sr-only">Actions</span></Th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const b = (k: Parameters<typeof best>[0]) => (r.test[k] === best(k) ? 'font-semibold text-fg' : 'text-fg-2')
                    return (
                      <Tr key={r.name}>
                        <Td>
                          <div className="flex items-center gap-2.5">
                            <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: modelColor(r.name) }} />
                            <button type="button" onClick={() => setCardId(r.id)} disabled={!r.id} className="font-medium whitespace-nowrap text-fg underline-offset-4 hover:underline" title="Open model card">
                              {r.display_name}
                            </button>
                            <span className="num text-muted">{r.version}</span>
                            {r.is_active && <Badge tone="accent">Serving</Badge>}
                            {r.name === comp.recommended.name && !r.is_active && <Badge>Recommended</Badge>}
                          </div>
                          <div className="mt-0.5 pl-5.5 text-xs text-muted">{MODEL_FAMILY[r.name] ?? 'Model'}{['logreg', 'random_forest', 'grad_boost'].includes(r.name) ? ' · required by the brief' : ''}</div>
                        </Td>
                        <Td numeric className="whitespace-nowrap text-fg-2">{num(r.cv_roc_auc_mean)}<span className="text-muted"> ± {num(r.cv_roc_auc_std)}</span></Td>
                        <Td numeric className="whitespace-nowrap"><span className={b('roc_auc')}>{num(r.test.roc_auc)}</span><div className="text-xs text-muted">{ci(r.test_ci95.roc_auc)}</div></Td>
                        <Td numeric className="whitespace-nowrap"><span className={b('pr_auc')}>{num(r.test.pr_auc)}</span><div className="text-xs text-muted">{ci(r.test_ci95.pr_auc)}</div></Td>
                        <Td numeric className="whitespace-nowrap"><span className={b('brier')}>{num(r.test.brier, 4)}</span><div className="text-xs text-muted">raw {num(r.test.brier_uncalibrated, 3)}</div></Td>
                        <Td numeric><span className={b('recall')}>{pct(r.test.recall, 1)}</span></Td>
                        <Td numeric className="text-fg-2">{pct(r.test.precision, 1)}</Td>
                        <Td numeric><span className={b('f1')}>{num(r.test.f1)}</span></Td>
                        <Td numeric><span className={b('lift_top_decile')}>{r.test.lift_top_decile.toFixed(2)}×</span></Td>
                        {hasRole('admin') && (
                          <Td className="text-right">
                            {!r.is_active && (
                              <Button variant="secondary" size="sm" onClick={() => onActivate(r)} loading={activate.isPending && activate.variables === r.id}>Make active</Button>
                            )}
                          </Td>
                        )}
                      </Tr>
                    )
                  })}
                </tbody>
              </Table>
            </TableWrap>
          </Panel>

          <Panel
            title="Curves"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Segmented size="sm" ariaLabel="Models shown" value={curveSet} onChange={(v) => setCurveSet(v as 'all' | 'core')} options={[{ value: 'all', label: 'All models' }, { value: 'core', label: 'Brief’s three' }]} />
                {tab === 'cal' && <Segmented size="sm" ariaLabel="Calibration" value={calRaw ? 'raw' : 'cal'} onChange={(v) => setCalRaw(v === 'raw')} options={[{ value: 'cal', label: 'After calibration' }, { value: 'raw', label: 'Before' }]} />}
              </div>
            }
            footnote={
              tab === 'roc' ? 'Discrimination at every threshold. The curves sit close together: on administrative data every model family ranks patients similarly, and the gains are in the third decimal.'
                : tab === 'pr' ? 'More informative than ROC when readmissions are rare. The dashed line is the base rate a random ranking would achieve.'
                  : tab === 'cal' ? 'Points on the diagonal mean a predicted 20% really is about 20%. Class weighting inflates raw probabilities; Platt scaling on out-of-fold predictions corrects them without changing the ranking.'
                    : 'ROC-AUC of the selected configuration on each patient-grouped cross-validation fold — a view of stability.'
            }
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <Tabs value={tab} onChange={setTab} tabs={[{ value: 'roc', label: 'ROC' }, { value: 'pr', label: 'Precision–recall' }, { value: 'cal', label: 'Calibration' }, { value: 'cv', label: 'Cross-validation' }]} />
              <ModelKey rows={curveRows} metric={tab === 'roc' ? (r) => `AUC ${r.test.roc_auc.toFixed(3)}` : tab === 'pr' ? (r) => `AP ${r.test.pr_auc.toFixed(3)}` : tab === 'cal' ? (r) => `Brier ${r.test.brier.toFixed(4)}` : (r) => `${r.cv_roc_auc_mean.toFixed(3)}`} />
            </div>
            <div className="mt-4">{tab === 'cv' ? <CvChart rows={curveRows} /> : <CurveChart rows={curveRows} curves={curves} tab={tab} calRaw={calRaw} />}</div>
          </Panel>

          <ThresholdExplorer rows={rows} />

          <Panel
            title="Are the differences real?"
            subtitle={allPairs ? `All ${comp.pairwise_auc_tests.length} pairs · paired bootstrap of the difference in test ROC-AUC (1,000 resamples)` : `${recommended?.display_name ?? 'Recommended model'} against every other model · paired bootstrap (1,000 resamples)`}
            actions={<Segmented size="sm" ariaLabel="Pairs shown" value={allPairs ? 'all' : 'rec'} onChange={(v) => setAllPairs(v === 'all')} options={[{ value: 'rec', label: 'Vs recommended' }, { value: 'all', label: 'All pairs' }]} />}
            footnote="If the 95% interval excludes zero (p < 0.05), the first model ranks patients better than the second beyond sampling noise. Differences of a few thousandths of AUC are common on administrative readmission data and often not significant."
          >
            <TableWrap>
              <Table className="text-sm">
                <thead><tr><Th>Comparison</Th><Th numeric>Difference in AUC</Th><Th numeric>95% interval</Th><Th numeric>p-value</Th><Th>Result</Th></tr></thead>
                <tbody>
                  {comp.pairwise_auc_tests.filter((t) => allPairs || t.model_a === comp.recommended.name || t.model_b === comp.recommended.name).map((t) => {
                    const a = rows.find((r) => r.name === t.model_a)?.display_name ?? t.model_a
                    const b = rows.find((r) => r.name === t.model_b)?.display_name ?? t.model_b
                    return (
                      <Tr key={`${t.model_a}-${t.model_b}`}>
                        <Td className="text-fg-2">{a} <span className="text-muted">vs</span> {b}</Td>
                        <Td numeric className="text-fg">{t.auc_diff > 0 ? '+' : '−'}{Math.abs(t.auc_diff).toFixed(4)}</Td>
                        <Td numeric className="text-muted">{ci(t.ci95, 4)}</Td>
                        <Td numeric className="text-fg-2">{pValue(t.p_value)}</Td>
                        <Td className={cn('text-sm', t.significant_at_0_05 ? 'text-fg' : 'text-muted')}>{t.significant_at_0_05 ? 'Significant' : 'Not significant'}</Td>
                      </Tr>
                    )
                  })}
                </tbody>
              </Table>
            </TableWrap>
          </Panel>

          <ExperimentsPanel />
        </div>
      )}
      <CardDrawer id={cardId} onClose={() => setCardId(null)} />
    </div>
  )
}
