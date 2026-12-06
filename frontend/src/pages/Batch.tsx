import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, XCircle } from 'lucide-react'
import Papa from 'papaparse'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/PageHeader'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Panel } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { Pagination } from '@/components/ui/Pagination'
import { Segmented } from '@/components/ui/Segmented'
import { EmptyState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Time, Tr } from '@/components/ui/Table'
import { PredictionDrawer } from '@/features/PredictionDrawer'
import { api, apiErrorMessage, fetchBlob } from '@/lib/api'
import { ageLabel, int, pct, relativeTime } from '@/lib/format'
import { describeTopDriver } from '@/lib/plainLanguage'
import { useBatchJob, useBatchJobs, useBatchResults } from '@/lib/queries'
import type { BatchJob, RiskTier } from '@/lib/types'
import { cn, downloadBlob } from '@/lib/utils'

const REQUIRED = [
  'gender', 'age', 'admission_type_id', 'discharge_disposition_id', 'admission_source_id', 'time_in_hospital',
  'num_lab_procedures', 'num_procedures', 'num_medications', 'diag_1', 'number_diagnoses',
]
const MAX_BYTES = 5_000_000
const MAX_ROWS = 10_000

interface Preview {
  file: File
  rows: number
  columns: string[]
  missing: string[]
  sample: Record<string, string>[]
}

const STATUS: Record<BatchJob['status'], { tone: 'neutral' | 'accent' | 'low' | 'high'; label: string }> = {
  queued: { tone: 'neutral', label: 'Queued' },
  running: { tone: 'accent', label: 'Scoring' },
  done: { tone: 'low', label: 'Complete' },
  failed: { tone: 'high', label: 'Failed' },
}

export default function Batch() {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [jobId, setJobId] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [tier, setTier] = useState<string>('all')
  const [errorsOpen, setErrorsOpen] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const qc = useQueryClient()

  const jobs = useBatchJobs()
  const job = useBatchJob(jobId)
  const done = job.data?.status === 'done'
  const results = useBatchResults(jobId, done, page, tier === 'all' ? undefined : tier)
  const status = job.data?.status
  useEffect(() => {
    if (status === 'done' || status === 'failed') qc.invalidateQueries({ queryKey: ['batch'], exact: true })
  }, [status, qc])

  const parse = useCallback((file: File) => {
    if (!file.name.toLowerCase().endsWith('.csv')) return toast.error('Choose a .csv file')
    if (file.size > MAX_BYTES) return toast.error('The file is larger than 5 MB')
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const columns = (res.meta.fields ?? []).map((c) => c.trim())
        const missing = REQUIRED.filter((c) => !columns.includes(c))
        setPreview({ file, rows: res.data.length, columns, missing, sample: res.data.slice(0, 5) })
      },
      error: (err) => toast.error(`The CSV couldn’t be read: ${err.message}`),
    })
  }, [])

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer.files?.[0]
    if (f) parse(f)
  }

  const upload = async () => {
    if (!preview) return
    setUploading(true)
    try {
      const body = new FormData()
      body.append('file', preview.file)
      const { data } = await api.post<BatchJob>('/predict/batch', body)
      setJobId(data.id)
      setPage(1)
      setTier('all')
      setPreview(null)
      toast.success('Upload accepted', { description: 'Rows are being scored in the background.' })
      qc.invalidateQueries({ queryKey: ['batch'] })
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Upload failed'))
    } finally {
      setUploading(false)
    }
  }

  const download = async (path: string, name: string) => {
    try {
      downloadBlob(await fetchBlob(path), name)
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Download failed'))
    }
  }

  const loadSample = async () => {
    try {
      const blob = await fetchBlob('/predict/sample-batch')
      parse(new File([blob], 'batch_example_50.csv', { type: 'text/csv' }))
    } catch (e) {
      toast.error(apiErrorMessage(e))
    }
  }

  const j = job.data
  const tooBig = preview && preview.rows > MAX_ROWS
  const canUpload = preview && !preview.missing.length && !tooBig && preview.rows > 0

  return (
    <div>
      <PageHeader
        title="Batch scoring"
        description="Score a discharge list in one go. Every row is checked, scored, explained and stored, and the results come back ranked by risk."
        actions={
          <>
            <Button variant="ghost" onClick={() => download('/predict/template', 'batch_template.csv')}>
              <FileSpreadsheet strokeWidth={1.5} /> Template
            </Button>
            <Button variant="secondary" onClick={loadSample}>Use a 50-row sample</Button>
          </>
        }
      />

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-6">
          <Panel title="Upload a file" subtitle={`CSV with the dataset’s column names, up to 5 MB and ${MAX_ROWS.toLocaleString()} rows. ${REQUIRED.length} columns are required; the rest default sensibly.`}>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              aria-label="Choose CSV file"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) parse(f)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onDragOver={(e) => {
                e.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              onClick={() => inputRef.current?.click()}
              className={cn(
                'flex w-full flex-col items-center justify-center rounded-md border border-dashed px-6 py-9 text-center transition-colors duration-150',
                dragging ? 'border-accent bg-accent-soft' : 'border-line-strong bg-surface-2 hover:border-faint',
              )}
            >
              <Upload className="size-5 text-muted" strokeWidth={1.5} />
              <span className="mt-2 text-base font-medium text-fg">Drop a CSV here, or choose a file</span>
              <span className="mt-1 text-sm text-muted">Column names are checked in your browser before anything is sent</span>
            </button>

            {preview && (
              <div className="mt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-medium">{preview.file.name}</p>
                    <p className="text-sm text-muted">
                      <span className="num">{int(preview.rows)}</span> rows · <span className="num">{preview.columns.length}</span> columns · <span className="num">{(preview.file.size / 1024).toFixed(0)}</span> KB
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>Remove</Button>
                    <Button onClick={upload} loading={uploading} disabled={!canUpload}>Score {int(preview.rows)} rows</Button>
                  </div>
                </div>
                {preview.missing.length > 0 ? (
                  <p className="flex items-start gap-2 text-sm text-high-ink"><XCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} /> Missing required columns: {preview.missing.join(', ')}</p>
                ) : tooBig ? (
                  <p className="flex items-start gap-2 text-sm text-high-ink"><XCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} /> Too many rows — the limit is {MAX_ROWS.toLocaleString()}.</p>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-low-ink"><CheckCircle2 className="size-4" strokeWidth={1.5} /> All required columns are present</p>
                )}
                <TableWrap>
                  <Table className="text-sm">
                    <thead>
                      <tr>{preview.columns.slice(0, 8).map((c) => <Th key={c}>{c}</Th>)}</tr>
                    </thead>
                    <tbody>
                      {preview.sample.map((r, i) => (
                        <Tr key={i}>{preview.columns.slice(0, 8).map((c) => <Td key={c} className="num whitespace-nowrap text-fg-2">{r[c] || '—'}</Td>)}</Tr>
                      ))}
                    </tbody>
                  </Table>
                </TableWrap>
                <p className="text-xs text-muted">First 5 rows and 8 columns shown.</p>
              </div>
            )}
          </Panel>

          {jobId && (
            <Panel
              title={j ? j.filename : 'Loading results'}
              subtitle={j?.model ? `Scored with ${j.model.display_name} ${j.model.version}` : undefined}
              actions={
                j && (
                  <>
                    <Badge tone={STATUS[j.status].tone}>
                      {(j.status === 'running' || j.status === 'queued') && <Loader2 className="animate-spin" />}
                      {STATUS[j.status].label}
                    </Badge>
                    {done && (
                      <Button variant="secondary" size="sm" onClick={() => download(`/predict/batch/${j.id}/download`, `${j.filename.replace(/\.csv$/i, '')}_scored.csv`)}>
                        <Download strokeWidth={1.5} /> Scored CSV
                      </Button>
                    )}
                  </>
                )
              }
            >
              {!j ? (
                <LoadingBlock />
              ) : (
                <div className="space-y-6">
                  <div>
                    <div className="mb-1.5 flex justify-between text-sm text-muted">
                      <span>
                        <span className="num">{int(j.scored_rows)}</span> scored · <span className="num">{int(j.failed_rows)}</span> rejected · <span className="num">{int(j.total_rows)}</span> rows
                      </span>
                      <span className="num">{Math.round(j.progress * 100)}%</span>
                    </div>
                    <div className="h-1 overflow-hidden rounded-full bg-sunken">
                      <div className="h-full rounded-full bg-fg transition-[width] duration-300" style={{ width: `${j.progress * 100}%` }} />
                    </div>
                    {j.status === 'failed' && j.message && <p className="mt-2 text-sm text-high-ink">{j.message}</p>}
                  </div>

                  {done && j.summary.by_tier && (
                    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4">
                      {(['high', 'medium', 'low'] as RiskTier[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setTier(t)
                            setPage(1)
                          }}
                          className="bg-surface p-3 text-left hover:bg-hover"
                        >
                          <dt><RiskBadge tier={t} size="sm" /></dt>
                          <dd className="num mt-2 text-lg">{int(j.summary.by_tier?.[t])}</dd>
                        </button>
                      ))}
                      <div className="bg-surface p-3">
                        <dt className="text-sm text-muted">Mean risk</dt>
                        <dd className="num mt-2 text-lg">{pct(j.summary.mean_probability, 1)}</dd>
                      </div>
                    </dl>
                  )}

                  {j.errors.length > 0 && (
                    <button type="button" onClick={() => setErrorsOpen(true)} className="flex w-full items-center gap-2 rounded-md border border-line bg-med-soft px-3 py-2 text-left text-sm text-med-ink">
                      <AlertTriangle className="size-4 shrink-0" strokeWidth={1.5} /> {j.failed_rows} {j.failed_rows === 1 ? 'row was' : 'rows were'} rejected — see why
                    </button>
                  )}

                  {done && (
                    <div>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-muted">Highest risk first. Select a row to see its explanation.</p>
                        <Segmented
                          size="sm"
                          ariaLabel="Filter by tier"
                          value={tier}
                          onChange={(v) => {
                            setTier(v)
                            setPage(1)
                          }}
                          options={[{ value: 'all', label: 'All' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]}
                        />
                      </div>
                      {results.isLoading ? (
                        <LoadingBlock rows={5} />
                      ) : results.data && results.data.items.length ? (
                        <>
                          <TableWrap>
                            <Table>
                              <thead>
                                <tr>
                                  <Th>Patient</Th>
                                  <Th numeric>Risk</Th>
                                  <Th>Tier</Th>
                                  <Th className="hidden md:table-cell">Main reason</Th>
                                </tr>
                              </thead>
                              <tbody>
                                {results.data.items.map((p) => (
                                  <Tr key={p.id} onClick={() => setSelected(p.id)}>
                                    <Td>
                                      <p className="num text-sm">{p.patient_ref ?? `#${p.id}`}</p>
                                      <p className="text-xs text-muted">{p.gender ?? '—'}, {ageLabel(p.age)}</p>
                                    </Td>
                                    <Td numeric className="text-sm">{pct(p.probability, 1)}</Td>
                                    <Td><RiskBadge tier={p.risk_tier} size="sm" short /></Td>
                                    <Td className="hidden max-w-[320px] truncate text-sm text-fg-2 md:table-cell">{describeTopDriver(p.top_driver) ?? '—'}</Td>
                                  </Tr>
                                ))}
                              </tbody>
                            </Table>
                          </TableWrap>
                          <Pagination page={results.data.page} pages={results.data.pages} total={results.data.total} onPage={setPage} />
                        </>
                      ) : (
                        <EmptyState title="No patients in this tier" description="Choose another tier above." />
                      )}
                    </div>
                  )}
                </div>
              )}
            </Panel>
          )}
        </div>

        <Panel title="Recent uploads" variant="plain">
          {jobs.isLoading ? (
            <LoadingBlock />
          ) : !jobs.data?.length ? (
            <EmptyState title="No uploads yet" description="Upload a CSV or try the 50-row sample." className="py-6" />
          ) : (
            <ul className="divide-y divide-line">
              {jobs.data.map((bj) => (
                <li key={bj.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setJobId(bj.id)
                      setPage(1)
                      setTier('all')
                    }}
                    className={cn('relative w-full py-3 pl-3 text-left hover:bg-hover', bj.id === jobId && 'bg-hover')}
                  >
                    {bj.id === jobId && <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-accent" aria-hidden />}
                    <div className="flex items-center justify-between gap-2 pr-2">
                      <p className="truncate text-sm font-medium">{bj.filename}</p>
                      <Badge tone={STATUS[bj.status].tone}>{STATUS[bj.status].label}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      <span className="num">{int(bj.scored_rows)}</span> rows{bj.summary.by_tier ? <> · <span className="num">{bj.summary.by_tier.high}</span> high</> : ''} · <Time iso={bj.created_at}>{relativeTime(bj.created_at)}</Time>
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Modal open={errorsOpen} onClose={() => setErrorsOpen(false)} title="Rejected rows" subtitle="These rows were skipped. Correct them and upload again.">
        <TableWrap>
          <Table className="text-sm">
            <thead><tr><Th numeric>Row</Th><Th>Field</Th><Th>Problem</Th></tr></thead>
            <tbody>
              {j?.errors.map((e, i) => (
                <Tr key={i}><Td numeric>{e.row}</Td><Td className="num">{e.field?.replace(/^body\./, '') ?? '—'}</Td><Td className="text-fg-2">{e.message}</Td></Tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      </Modal>
      <PredictionDrawer id={selected} onClose={() => setSelected(null)} />
    </div>
  )
}
