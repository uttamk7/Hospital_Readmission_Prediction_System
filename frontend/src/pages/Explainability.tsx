import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip } from '@/components/charts/ChartTooltip'
import { ViewAsTable } from '@/components/charts/ViewAsTable'
import { PageHeader } from '@/components/layout/PageHeader'
import { AuthImage } from '@/components/ui/AuthImage'
import { Card, Panel } from '@/components/ui/Card'
import { Select } from '@/components/ui/Field'
import { Segmented } from '@/components/ui/Segmented'
import { ErrorState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Tr } from '@/components/ui/Table'
import { axisProps } from '@/lib/chart'
import { MODEL_SHORT, modelColor } from '@/lib/format'
import { useGlobalExplain } from '@/lib/queries'
import { useModelPicker } from '@/lib/useModelPicker'

const FIGURE_LABELS: Record<string, string> = {
  shap_beeswarm: 'SHAP summary (beeswarm)',
  shap_importance: 'Mean |SHAP| importance',
  calibration: 'Calibration before and after',
  confusion_matrix: 'Confusion matrix at threshold',
  threshold_tradeoff: 'Threshold trade-off',
  fairness_age_band: 'Recall by age band',
  fairness_gender: 'Recall by gender',
  fairness_race: 'Recall by race',
}

export default function Explainability() {
  const { models, id, setId, options, selected } = useModelPicker()
  const { data, isLoading, error, refetch } = useGlobalExplain(id)
  const [fig, setFig] = useState('shap_beeswarm')
  const top = data?.importance.slice(0, 15) ?? []
  const color = selected ? modelColor(selected.name) : 'var(--fg-2)'
  const figure = data ? (data.figures.includes(fig) ? fig : data.figures[0]) : null

  return (
    <div>
      <PageHeader
        title="What drives predicted risk"
        description="SHAP values attribute each prediction to its inputs. One-hot columns are summed back to the original clinical feature, so explanations read in clinical terms rather than encoder columns."
        actions={options.length > 0 && <Segmented ariaLabel="Model" value={id ?? 0} onChange={setId} options={options.map((m) => ({ value: m.id, label: MODEL_SHORT[m.name] ? `${m.display_name}` : m.display_name }))} />}
      />
      {models.error || error ? (
        <Card><ErrorState error={models.error ?? error} onRetry={() => refetch()} /></Card>
      ) : isLoading || !data ? (
        <Card className="p-6"><LoadingBlock rows={10} /></Card>
      ) : (
        <div className="space-y-8">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Panel
              title="Global importance"
              subtitle={<>Mean absolute SHAP value over <span className="num">{data.n_rows.toLocaleString()}</span> held-out patients, in {data.units}</>}
              footnote="Importance measures how much a factor moves predictions, in either direction. It is an association within this dataset, not a causal effect."
            >
              <ViewAsTable columns={['Feature', 'Mean |SHAP|', 'Mean SHAP']} rows={data.importance.map((r) => [r.label, r.mean_abs_shap.toFixed(4), r.mean_shap.toFixed(4)])}>
                <div style={{ height: top.length * 26 + 36 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={top} layout="vertical" margin={{ top: 0, right: 52, left: 0, bottom: 4 }} barCategoryGap={6}>
                      <CartesianGrid horizontal={false} />
                      <XAxis type="number" tickFormatter={(v) => Number(v).toFixed(2)} {...axisProps} />
                      <YAxis type="category" dataKey="label" width={204} interval={0} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--fg-2)', className: 'tick-cat' }} />
                      <Tooltip cursor={{ fill: 'var(--hover)' }} content={<ChartTooltip valueFormatter={(v) => v.toFixed(4)} />} />
                      <Bar dataKey="mean_abs_shap" name="Mean |SHAP|" fill={color} radius={[0, 2, 2, 0]} isAnimationActive={false}>
                        <LabelList dataKey="mean_abs_shap" position="right" formatter={(v: unknown) => Number(v).toFixed(3)} style={{ fontSize: 11, fill: 'var(--muted)', fontFamily: 'var(--font-mono)' }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ViewAsTable>
            </Panel>

            <Panel
              title="Report figures"
              subtitle="Generated at training time for the written report. Select to open full size."
              actions={
                data.figures.length > 0 && (
                  <Select aria-label="Figure" value={figure ?? ''} onChange={(e) => setFig(e.target.value)} className="h-8 w-60 text-sm">
                    {data.figures.map((f) => <option key={f} value={f}>{FIGURE_LABELS[f] ?? f.replace(/_/g, ' ')}</option>)}
                  </Select>
                )
              }
            >
              {id && figure ? <AuthImage key={`${id}-${figure}`} path={`/explain/figures/${id}/${figure}`} alt={FIGURE_LABELS[figure] ?? figure} /> : <p className="text-sm text-muted">No figures for this model.</p>}
            </Panel>
          </div>

          {data.odds_ratios && (
            <Panel
              title="Logistic regression odds ratios"
              subtitle="The 25 largest effects, as exp(coefficient)"
              footnote="Numeric features are standardised, so their odds ratio is per one standard deviation. Categories are one-hot encoded without a dropped reference under L1/L2 regularisation, so a category’s odds ratio is relative to the average level of that feature."
            >
              <TableWrap>
                <Table className="text-sm">
                  <thead><tr><Th>Term</Th><Th>Scale</Th><Th numeric>Coefficient</Th><Th numeric>Odds ratio</Th><Th className="hidden w-56 md:table-cell"><span className="sr-only">Effect</span></Th></tr></thead>
                  <tbody>
                    {data.odds_ratios.map((o) => {
                      const up = o.odds_ratio >= 1
                      const w = Math.min(50, Math.abs(Math.log(o.odds_ratio)) * 30)
                      return (
                        <Tr key={o.term}>
                          <Td className="text-fg">{o.term.replace('infrequent_sklearn', 'other (rare)')}</Td>
                          <Td className="text-muted">{o.kind}</Td>
                          <Td numeric className="text-fg-2">{o.coef.toFixed(3)}</Td>
                          <Td numeric className={up ? 'text-high-ink' : 'text-accent-ink'}>{o.odds_ratio.toFixed(2)}</Td>
                          <Td className="hidden md:table-cell">
                            <div className="relative h-2">
                              <div className="absolute inset-y-[-2px] left-1/2 w-px bg-line-strong" />
                              <div className="absolute inset-y-0 rounded-[2px]" style={{ [up ? 'left' : 'right']: '50%', width: `${w}%`, background: up ? 'var(--up)' : 'var(--down)' }} />
                            </div>
                          </Td>
                        </Tr>
                      )
                    })}
                  </tbody>
                </Table>
              </TableWrap>
            </Panel>
          )}
        </div>
      )}
    </div>
  )
}
