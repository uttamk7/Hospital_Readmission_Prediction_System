import { Badge } from '@/components/ui/Badge'
import { Panel } from '@/components/ui/Card'
import { EmptyState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Tr } from '@/components/ui/Table'
import { int, MODEL_SHORT, modelColor, pct } from '@/lib/format'
import { useExperiments } from '@/lib/queries'
import type { MeanStd } from '@/lib/types'

const EXP_LABEL: Record<string, string> = {
  X2: 'Imbalance handling',
  X3: 'First encounter only',
  X4: 'Without prior utilisation',
  X5: 'Sensitive attribute',
}

const ms = (m: MeanStd | undefined) => (m ? `${m.mean.toFixed(3)} ± ${m.std.toFixed(3)}` : '—')

export function ExperimentsPanel() {
  const { data, isLoading, error } = useExperiments()
  return (
    <Panel
      title="Experiments and ablations"
      subtitle="SMOTE against class weighting, sensitivity analyses and feature ablations, cross-validated on the training set"
      footnote={data ? `${data.cv}. ${data.threshold_note}` : undefined}
    >
      {isLoading ? (
        <LoadingBlock rows={5} />
      ) : error || !data ? (
        <EmptyState title="Experiments haven’t been run" description="Run the experiments step of the training pipeline (make experiments) to fill this table." />
      ) : (
        <TableWrap>
          <Table className="text-sm">
            <thead>
              <tr>
                <Th>Experiment</Th>
                <Th>Model</Th>
                <Th>Variant</Th>
                <Th numeric>Rows</Th>
                <Th numeric>ROC-AUC</Th>
                <Th numeric>PR-AUC</Th>
                <Th numeric>Recall @ 0.5</Th>
                <Th numeric>Flagged @ 0.5</Th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((r, i) => (
                <Tr key={i}>
                  <Td className="whitespace-nowrap"><Badge tone="outline">{r.experiment}</Badge> <span className="ml-1 text-fg-2">{EXP_LABEL[r.experiment] ?? ''}</span></Td>
                  <Td className="whitespace-nowrap"><span className="mr-1.5 inline-block h-0.5 w-3 align-middle" style={{ background: modelColor(r.model) }} />{MODEL_SHORT[r.model] ?? r.model}</Td>
                  <Td className="text-fg" title={r.note}>{r.variant}</Td>
                  <Td numeric>{int(r.n_rows)}</Td>
                  <Td numeric className="whitespace-nowrap">{ms(r.roc_auc)}</Td>
                  <Td numeric className="whitespace-nowrap">{ms(r.pr_auc)}</Td>
                  <Td numeric>{pct(r.recall_at_0_5?.mean, 1)}</Td>
                  <Td numeric>{pct(r.flagged_at_0_5?.mean, 1)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
    </Panel>
  )
}
