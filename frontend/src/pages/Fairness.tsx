import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip } from '@/components/charts/ChartTooltip'
import { PageHeader } from '@/components/layout/PageHeader'
import { Card, Panel } from '@/components/ui/Card'
import { InfoTip } from '@/components/ui/InfoTip'
import { Segmented } from '@/components/ui/Segmented'
import { ErrorState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Tr } from '@/components/ui/Table'
import { Tabs } from '@/components/ui/Tabs'
import { axisProps } from '@/lib/chart'
import { int, num, pct } from '@/lib/format'
import { useFairness } from '@/lib/queries'
import { useModelPicker } from '@/lib/useModelPicker'

const ATTRS = [
  { value: 'age_band', label: 'Age band' },
  { value: 'gender', label: 'Gender' },
  { value: 'race', label: 'Race' },
] as const
type Attr = (typeof ATTRS)[number]['value']
const AGE_ORDER = ['<40', '40-64', '65-79', '80+']

export default function Fairness() {
  const { id, setId, options, models } = useModelPicker()
  const { data, isLoading, error, refetch } = useFairness(id ?? undefined)
  const [attr, setAttr] = useState<Attr>('age_band')
  const a = data?.attributes[attr]
  const groups = [...(a?.groups ?? [])].sort((x, y) => (attr === 'age_band' ? AGE_ORDER.indexOf(x.group) - AGE_ORDER.indexOf(y.group) : y.n - x.n))
  const chart = groups.map((g) => ({ ...g, label: g.group === 'nan' ? 'Not recorded' : g.group }))
  const attrLabel = ATTRS.find((x) => x.value === attr)?.label.toLowerCase()

  const gaps = a
    ? [
        { label: 'Recall gap', value: a.equal_opportunity_gap !== null ? pct(a.equal_opportunity_gap, 1) : '—', def: 'Equal-opportunity gap: the largest difference in recall (share of actual readmissions caught) between any two reliable groups.' },
        { label: 'False-positive gap', value: a.fpr_gap !== null ? pct(a.fpr_gap, 1) : '—', def: 'Largest difference in false-positive rate between reliable groups: how unevenly unnecessary follow-up falls.' },
        { label: 'AUC gap', value: num(a.auc_gap, 3), def: 'Largest difference in ROC-AUC between reliable groups: how unevenly the model ranks patients.' },
        { label: 'Overall recall', value: pct(data!.overall.recall, 1), def: `Recall across the whole test set at the operating threshold of ${pct(data!.threshold, 1)}.` },
      ]
    : []

  return (
    <div>
      <PageHeader
        title="Fairness audit"
        description="Does the model catch readmissions equally well across groups? Every metric is computed on the held-out test set at the model’s operating threshold."
        actions={options.length > 0 && <Segmented ariaLabel="Model" value={id ?? 0} onChange={setId} options={options.map((m) => ({ value: m.id, label: m.display_name }))} />}
      />
      {error || models.error ? (
        <Card><ErrorState error={error ?? models.error} onRetry={() => refetch()} /></Card>
      ) : isLoading || !data || !a ? (
        <Card className="p-6"><LoadingBlock rows={10} /></Card>
      ) : (
        <div className="space-y-8">
          <Tabs value={attr} onChange={setAttr} tabs={ATTRS.map((x) => ({ value: x.value, label: x.label }))} />
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line xl:grid-cols-4">
            {gaps.map((g) => (
              <div key={g.label} className="bg-surface p-5">
                <dt className="flex items-center gap-1.5 text-sm text-muted">{g.label}<InfoTip side="bottom">{g.def}</InfoTip></dt>
                <dd className="num mt-2 text-xl">{g.value}</dd>
              </div>
            ))}
          </dl>

          <Panel
            title={`Recall and false-positive rate by ${attrLabel}`}
            subtitle="The dashed line marks overall recall. Small groups are flagged in the table below."
            actions={
              <ul className="flex flex-wrap gap-4 text-xs text-fg-2">
                <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-[var(--m-random_forest)]" />Recall</li>
                <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-[var(--m-grad_boost)]" />False-positive rate</li>
                <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-[var(--m-logreg)]" />Observed readmission rate</li>
              </ul>
            }
          >
            <div style={{ height: chart.length * 64 + 48 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} layout="vertical" margin={{ top: 24, right: 24, left: 0, bottom: 8 }} barGap={2} barCategoryGap="22%">
                  <CartesianGrid horizontal={false} />
                  <XAxis type="number" domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} {...axisProps} />
                  <YAxis type="category" dataKey="label" width={110} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--fg-2)', className: 'tick-cat' }} />
                  <Tooltip cursor={{ fill: 'var(--hover)' }} content={<ChartTooltip valueFormatter={(v) => pct(v, 1)} />} />
                  <ReferenceLine x={data.overall.recall} stroke="var(--fg)" strokeDasharray="3 3" label={{ value: `Overall recall ${pct(data.overall.recall, 1)}`, position: 'top', fontSize: 11, fill: 'var(--fg-2)' }} />
                  <Bar dataKey="recall" name="Recall" fill="var(--m-random_forest)" radius={[0, 2, 2, 0]} maxBarSize={12} isAnimationActive={false} />
                  <Bar dataKey="fpr" name="False-positive rate" fill="var(--m-grad_boost)" radius={[0, 2, 2, 0]} maxBarSize={12} isAnimationActive={false} />
                  <Bar dataKey="base_rate" name="Observed readmission rate" fill="var(--m-logreg)" radius={[0, 2, 2, 0]} maxBarSize={12} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <Panel
            variant="plain"
            title="Subgroup metrics"
            footnote={
              <>
                Groups with fewer than {data.min_reliable_group_size} test patients are shown but excluded from the gaps above: with so few readmissions, their recall can swing by many points from a handful of patients. Gaps partly reflect real differences in base rates (older patients are readmitted more often) and are reported for transparency and monitoring rather than corrected.
              </>
            }
          >
            <TableWrap className="mx-0 px-0">
              <Table className="text-sm">
                <thead>
                  <tr><Th>Group</Th><Th numeric>Patients</Th><Th numeric>Observed rate</Th><Th numeric>Mean predicted</Th><Th numeric>ROC-AUC</Th><Th numeric>Recall</Th><Th numeric>FPR</Th><Th numeric>Precision</Th><Th numeric>Flagged</Th></tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <Tr key={g.group} className={g.reliable ? '' : 'text-muted'}>
                      <Td className="whitespace-nowrap text-fg">
                        {g.group === 'nan' ? 'Not recorded' : g.group}
                        {!g.reliable && <span className="ml-2 text-xs text-med-ink">small group</span>}
                      </Td>
                      <Td numeric>{int(g.n)}</Td>
                      <Td numeric>{pct(g.base_rate, 1)}</Td>
                      <Td numeric>{pct(g.mean_predicted, 1)}</Td>
                      <Td numeric>{num(g.roc_auc, 3)}</Td>
                      <Td numeric className="font-medium">{pct(g.recall, 1)}</Td>
                      <Td numeric>{pct(g.fpr, 1)}</Td>
                      <Td numeric>{pct(g.precision, 1)}</Td>
                      <Td numeric>{pct(g.flagged_rate, 1)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </Panel>
        </div>
      )}
    </div>
  )
}
