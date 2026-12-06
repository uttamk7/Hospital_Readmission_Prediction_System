import { Search } from 'lucide-react'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/components/layout/PageHeader'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { Panel } from '@/components/ui/Card'
import { Input, Select } from '@/components/ui/Field'
import { Pagination } from '@/components/ui/Pagination'
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Time, Tr } from '@/components/ui/Table'
import { PredictionDrawer } from '@/features/PredictionDrawer'
import { ageLabel, pct, relativeTime } from '@/lib/format'
import { describeTopDriver } from '@/lib/plainLanguage'
import { useModels, usePredictions } from '@/lib/queries'

export default function HistoryPage() {
  const [params, setParams] = useSearchParams()
  const page = Number(params.get('page') ?? 1)
  const tier = params.get('tier') ?? ''
  const source = params.get('source') ?? ''
  const modelId = params.get('model') ?? ''
  const sort = params.get('sort') ?? '-created_at'
  const qParam = params.get('q') ?? ''
  const [q, setQ] = useState(qParam)
  const selected = params.get('id') ? Number(params.get('id')) : null
  const models = useModels()

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    if (!('page' in patch)) next.delete('page')
    setParams(next, { replace: true })
  }

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onSearch = (value: string) => {
    setQ(value)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => update({ q: value }), 300)
  }

  const sortBy = (col: 'created_at' | 'probability') => {
    const cur = sort.replace('-', '')
    update({ sort: cur === col && sort.startsWith('-') ? col : `-${col}` })
  }
  const sortState = (col: string) => (sort.replace('-', '') === col ? (sort.startsWith('-') ? 'desc' : 'asc') : null)

  const { data, isLoading, error, refetch, isFetching } = usePredictions({
    page, size: 25, tier: tier || undefined, source: source || undefined, q: qParam || undefined,
    model_id: modelId ? Number(modelId) : undefined, sort,
  })

  return (
    <div>
      <PageHeader title="History" description="Every assessment is stored with its inputs, model version, explanation and author. Filters live in the address bar, so a view can be shared." />
      <Panel
        variant="plain"
        title={data ? <><span className="num">{data.total.toLocaleString()}</span> predictions</> : 'Predictions'}
        subtitle={isFetching && !isLoading ? 'Updating…' : undefined}
        actions={
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <div className="relative w-full sm:w-52">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" strokeWidth={1.5} />
              <Input value={q} onChange={(e) => onSearch(e.target.value)} placeholder="Patient reference" className="h-8 pl-9 text-sm" aria-label="Search by patient reference" />
            </div>
            <Select aria-label="Risk tier" value={tier} onChange={(e) => update({ tier: e.target.value })} className="h-8 w-32 text-sm">
              <option value="">All tiers</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </Select>
            <Select aria-label="Source" value={source} onChange={(e) => update({ source: e.target.value })} className="h-8 w-32 text-sm">
              <option value="">All sources</option>
              <option value="single">Single</option>
              <option value="batch">Batch</option>
            </Select>
            <Select aria-label="Model" value={modelId} onChange={(e) => update({ model: e.target.value })} className="h-8 w-44 text-sm">
              <option value="">All models</option>
              {models.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name} {m.version}</option>)}
            </Select>
          </div>
        }
      >
        {error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : isLoading || !data ? (
          <LoadingBlock rows={8} />
        ) : data.items.length === 0 ? (
          <EmptyState title="No predictions match" description="Loosen the filters, or run an assessment first." />
        ) : (
          <>
            <TableWrap className="mx-0 px-0">
              <Table>
                <thead>
                  <tr>
                    <Th>Patient</Th>
                    <Th numeric sort={sortState('probability')} onSort={() => sortBy('probability')}>Risk</Th>
                    <Th>Tier</Th>
                    <Th className="hidden lg:table-cell">Main reason</Th>
                    <Th className="hidden md:table-cell">Model</Th>
                    <Th className="hidden sm:table-cell">Source</Th>
                    <Th numeric className="hidden md:table-cell" sort={sortState('created_at')} onSort={() => sortBy('created_at')}>Assessed</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((p) => (
                    <Tr key={p.id} onClick={() => update({ id: String(p.id), page: String(page) })}>
                      <Td>
                        <p className="num text-sm">{p.patient_ref ?? <span className="text-muted">#{p.id}</span>}</p>
                        <p className="text-xs text-muted">{p.gender ?? '—'}, {ageLabel(p.age)}</p>
                      </Td>
                      <Td numeric className="text-sm">{pct(p.probability, 1)}</Td>
                      <Td><RiskBadge tier={p.risk_tier} size="sm" short /></Td>
                      <Td className="hidden max-w-[280px] truncate text-sm text-fg-2 lg:table-cell">{describeTopDriver(p.top_driver) ?? '—'}</Td>
                      <Td className="hidden text-sm whitespace-nowrap text-fg-2 md:table-cell">{p.model.display_name} <span className="num text-muted">{p.model.version}</span></Td>
                      <Td className="hidden text-sm text-fg-2 capitalize sm:table-cell">{p.source}</Td>
                      <Td numeric className="hidden text-xs text-muted md:table-cell"><Time iso={p.created_at}>{relativeTime(p.created_at)}</Time></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={(p) => update({ page: String(p) })} />
          </>
        )}
      </Panel>
      <PredictionDrawer id={selected} onClose={() => update({ id: null, page: String(page) })} />
    </div>
  )
}
