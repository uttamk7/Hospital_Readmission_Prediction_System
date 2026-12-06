import { useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/PageHeader'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Panel } from '@/components/ui/Card'
import { Field, Input, Select } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { Pagination } from '@/components/ui/Pagination'
import { EmptyState, ErrorState, LoadingBlock } from '@/components/ui/States'
import { Table, TableWrap, Td, Th, Time, Tr } from '@/components/ui/Table'
import { Tabs } from '@/components/ui/Tabs'
import { api, apiErrorMessage } from '@/lib/api'
import { useAuth } from '@/lib/authContext'
import { dateTime, int, relativeTime } from '@/lib/format'
import { useAudit, useSystem, useUsers } from '@/lib/queries'
import type { Role, User } from '@/lib/types'

interface NewUser {
  full_name: string
  email: string
  role: Role
  password: string
}

function UsersTab() {
  const { data, isLoading, error, refetch } = useUsers()
  const { user: me } = useAuth()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<NewUser>({ defaultValues: { role: 'clinician' } })

  const patch = async (u: User, body: Partial<User>) => {
    try {
      await api.patch(`/admin/users/${u.id}`, body)
      toast.success(`${u.full_name} updated`)
      qc.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) {
      toast.error(apiErrorMessage(e))
    }
  }

  const create = async (v: NewUser) => {
    try {
      await api.post('/admin/users', v)
      toast.success(`${v.email} added`)
      setOpen(false)
      reset({ role: 'clinician', full_name: '', email: '', password: '' })
      qc.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) {
      toast.error(apiErrorMessage(e))
    }
  }

  return (
    <Panel
      variant="plain"
      title="Users"
      subtitle="Clinicians assess patients, analysts have read-only access to models and data, and admins manage users and models."
      actions={<Button size="sm" variant="secondary" onClick={() => setOpen(true)}><Plus strokeWidth={1.5} /> Add user</Button>}
    >
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <LoadingBlock rows={5} />
      ) : (
        <TableWrap className="mx-0 px-0">
          <Table>
            <thead>
              <tr>
                <Th>User</Th>
                <Th>Role</Th>
                <Th>Status</Th>
                <Th numeric className="hidden md:table-cell">Last sign-in</Th>
                <Th className="text-right"><span className="sr-only">Actions</span></Th>
              </tr>
            </thead>
            <tbody>
              {data.map((u) => (
                <Tr key={u.id}>
                  <Td>
                    <p className="text-sm text-fg">{u.full_name}{u.id === me?.id && <span className="ml-1.5 text-xs text-muted">you</span>}</p>
                    <p className="text-xs text-muted">{u.email}</p>
                  </Td>
                  <Td>
                    <Select aria-label={`Role for ${u.email}`} value={u.role} disabled={u.id === me?.id} onChange={(e) => patch(u, { role: e.target.value as Role })} className="h-8 w-32 text-sm">
                      <option value="clinician">Clinician</option>
                      <option value="analyst">Analyst</option>
                      <option value="admin">Admin</option>
                    </Select>
                  </Td>
                  <Td>{u.is_active ? <Badge tone="low">Active</Badge> : <Badge tone="neutral">Disabled</Badge>}</Td>
                  <Td numeric className="hidden text-xs text-muted md:table-cell"><Time iso={u.last_login_at}>{relativeTime(u.last_login_at)}</Time></Td>
                  <Td className="text-right">
                    <Button variant={u.is_active ? 'danger' : 'secondary'} size="sm" disabled={u.id === me?.id} onClick={() => patch(u, { is_active: !u.is_active })}>
                      {u.is_active ? 'Disable' : 'Enable'}
                    </Button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Add a user" subtitle="They can change the temporary password after signing in.">
        <form id="new-user" onSubmit={handleSubmit(create)} className="space-y-4" noValidate>
          <Field label="Full name" htmlFor="nu-name" error={errors.full_name?.message} required>
            <Input id="nu-name" {...register('full_name', { required: 'Enter a name' })} aria-invalid={!!errors.full_name} />
          </Field>
          <Field label="Email" htmlFor="nu-email" error={errors.email?.message} required>
            <Input id="nu-email" type="email" {...register('email', { required: 'Enter an email address', pattern: { value: /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/, message: 'That doesn’t look like an email address' } })} aria-invalid={!!errors.email} />
          </Field>
          <Field label="Role" htmlFor="nu-role" required>
            <Select id="nu-role" {...register('role')}>
              <option value="clinician">Clinician</option>
              <option value="analyst">Analyst</option>
              <option value="admin">Admin</option>
            </Select>
          </Field>
          <Field label="Temporary password" htmlFor="nu-pw" error={errors.password?.message} help="At least 8 characters, with letters and numbers." required>
            <Input
              id="nu-pw"
              type="password"
              autoComplete="new-password"
              {...register('password', { required: 'Enter a password', minLength: { value: 8, message: 'Use at least 8 characters' }, validate: (v) => (/[A-Za-z]/.test(v) && /\d/.test(v)) || 'Use both letters and numbers' })}
              aria-invalid={!!errors.password}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Add user</Button>
          </div>
        </form>
      </Modal>
    </Panel>
  )
}

function AuditTab() {
  const [page, setPage] = useState(1)
  const [action, setAction] = useState('')
  const { data, isLoading, error, refetch } = useAudit(page, action)
  return (
    <Panel
      variant="plain"
      title="Audit log"
      subtitle="Every sign-in, prediction, batch upload, user change and model activation."
      actions={
        <Select aria-label="Filter by action" value={action} onChange={(e) => { setAction(e.target.value); setPage(1) }} className="h-8 w-44 text-sm">
          <option value="">All actions</option>
          <option value="auth">Sign-ins</option>
          <option value="prediction">Predictions</option>
          <option value="batch">Batch uploads</option>
          <option value="model">Model changes</option>
          <option value="user">User changes</option>
        </Select>
      }
    >
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <LoadingBlock rows={8} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No events" description="Nothing matches this filter yet." />
      ) : (
        <>
          <TableWrap className="mx-0 px-0">
            <Table className="text-sm">
              <thead>
                <tr><Th>When</Th><Th>Action</Th><Th className="hidden sm:table-cell">User</Th><Th className="hidden lg:table-cell">Details</Th><Th className="hidden md:table-cell">IP address</Th></tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <Tr key={a.id}>
                    <Td className="whitespace-nowrap text-fg-2"><Time iso={a.created_at}>{dateTime(a.created_at)}</Time></Td>
                    <Td className="num whitespace-nowrap"><span className={a.action.includes('failed') ? 'text-high-ink' : 'text-fg'}>{a.action}</span></Td>
                    <Td className="hidden text-fg-2 sm:table-cell">{a.user_email ?? '—'}</Td>
                    <Td className="num hidden max-w-[360px] truncate text-xs text-muted lg:table-cell" title={JSON.stringify(a.meta)}>
                      {a.entity ? `${a.entity} ${a.entity_id} ` : ''}
                      {Object.keys(a.meta).length ? JSON.stringify(a.meta) : ''}
                    </Td>
                    <Td className="num hidden text-xs text-muted md:table-cell">{a.ip ?? '—'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />
        </>
      )}
    </Panel>
  )
}

function SystemTab() {
  const { data, isLoading, error, refetch } = useSystem()
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  if (isLoading || !data) return <LoadingBlock rows={6} className="max-w-xl" />
  return (
    <div className="space-y-8">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
        {Object.entries(data.counts).map(([k, v]) => (
          <div key={k} className="bg-surface p-4">
            <dt className="text-sm text-muted">{k.charAt(0).toUpperCase() + k.slice(1).replace('_', ' ')}</dt>
            <dd className="num mt-1.5 text-lg">{int(v)}</dd>
          </div>
        ))}
      </dl>
      <Panel variant="plain" title="Runtime">
        <dl className="divide-y divide-line border-b border-line text-sm">
          {[
            ['Application version', data.app_version],
            ['Environment', data.environment],
            ['Python', data.python],
            ['Database', data.database],
            ['Model registry', data.registry_dir],
            ['Models loaded in this worker', data.loaded_models.join(', ') || '—'],
          ].map(([k, v]) => (
            <div key={k} className="grid gap-1 py-2.5 sm:grid-cols-[240px_minmax(0,1fr)]">
              <dt className="text-muted">{k}</dt>
              <dd className="num truncate text-fg" title={v}>{v}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  )
}

export default function Admin() {
  const [tab, setTab] = useState<'users' | 'audit' | 'system'>('users')
  return (
    <div>
      <PageHeader title="Administration" description="Manage who has access, review the audit trail and check the running system." />
      <Tabs
        className="mb-8"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'users', label: 'Users' },
          { value: 'audit', label: 'Audit log' },
          { value: 'system', label: 'System' },
        ]}
      />
      {tab === 'users' && <UsersTab />}
      {tab === 'audit' && <AuditTab />}
      {tab === 'system' && <SystemTab />}
    </div>
  )
}
