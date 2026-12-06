import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageHeader } from '@/components/layout/PageHeader'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { Panel } from '@/components/ui/Card'
import { Input } from '@/components/ui/Field'
import { Pagination } from '@/components/ui/Pagination'
import { Segmented } from '@/components/ui/Segmented'
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Time, Tr } from '@/components/ui/Table'
import { ageLabel, pct, relativeTime } from '@/lib/format'
import { usePatients } from '@/lib/queries'

export default function Patients() {
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [tier, setTier] = useState('all')
  const navigate = useNavigate()

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(q)
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  const { data, isLoading, error, refetch } = usePatients({ page, size: 25, q: debounced || undefined, tier: tier === 'all' ? undefined : tier })

  return (
    <div>
      <PageHeader title="Patients" description="Patients are identified by a pseudonymous reference. Each row shows the most recent estimate; open a patient to see how their risk has changed." />
      <Panel
        variant="plain"
        title={data ? <><span className="num">{data.total.toLocaleString()}</span> patients</> : 'Patients'}
        actions={
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <div className="relative w-full sm:w-52">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" strokeWidth={1.5} />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Patient reference" className="h-8 pl-9 text-sm" aria-label="Search patients" />
            </div>
            <Segmented size="sm" ariaLabel="Latest tier" value={tier} onChange={(v) => { setTier(v); setPage(1) }} options={[{ value: 'all', label: 'All' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
          </div>
        }
      >
        {error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : isLoading || !data ? (
          <LoadingBlock rows={8} />
        ) : data.items.length === 0 ? (
          <EmptyState title="No patients yet" description="Patients appear once an assessment includes a patient reference." />
        ) : (
          <>
            <TableWrap className="mx-0 px-0">
              <Table>
                <thead>
                  <tr>
                    <Th>Patient</Th>
                    <Th numeric>Latest risk</Th>
                    <Th>Tier</Th>
                    <Th numeric className="hidden sm:table-cell">Assessments</Th>
                    <Th numeric className="hidden md:table-cell">Last assessed</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((p) => (
                    <Tr key={p.id} onClick={() => navigate(`/patients/${encodeURIComponent(p.patient_ref)}`)}>
                      <Td>
                        <p className="num text-sm">{p.patient_ref}</p>
                        <p className="text-xs text-muted">{p.gender ?? '—'}, {ageLabel(p.age_bracket)}</p>
                      </Td>
                      <Td numeric className="text-sm">{pct(p.last_probability, 1)}</Td>
                      <Td>{p.last_risk_tier ? <RiskBadge tier={p.last_risk_tier} size="sm" short /> : '—'}</Td>
                      <Td numeric className="hidden text-sm sm:table-cell">{p.n_predictions}</Td>
                      <Td numeric className="hidden text-xs text-muted md:table-cell"><Time iso={p.last_assessed_at}>{relativeTime(p.last_assessed_at)}</Time></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
          </>
        )}
      </Panel>
    </div>
  )
}
