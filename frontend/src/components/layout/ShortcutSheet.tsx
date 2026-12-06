import { useAuth } from '@/lib/authContext'
import { Modal } from '../ui/Modal'
import { ALL_NAV } from './nav'

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex items-center gap-1">
      {keys.map((k, i) => (
        <kbd key={i} className="num min-w-5 rounded-[3px] border border-line-strong bg-surface-2 px-1.5 py-0.5 text-center text-xs text-fg-2">
          {k}
        </kbd>
      ))}
    </span>
  )
}

export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth()
  const nav = ALL_NAV.filter((n) => n.key && (!n.roles || (user && n.roles.includes(user.role))))
  const general: [string, string[]][] = [
    ['Open command menu', ['⌘', 'K']],
    ['Show keyboard shortcuts', ['?']],
    ['Next step in the assessment form', ['Enter']],
    ['Close a dialog or drawer', ['Esc']],
  ]
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" subtitle="Navigation shortcuts are two keys pressed in sequence.">
      <div className="space-y-5">
        <section>
          <h3 className="mb-1 text-xs font-medium text-muted">General</h3>
          <dl className="divide-y divide-line">
            {general.map(([label, keys]) => (
              <div key={label} className="flex items-center justify-between py-2 text-sm">
                <dt className="text-fg-2">{label}</dt>
                <dd><Keys keys={keys} /></dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h3 className="mb-1 text-xs font-medium text-muted">Go to</h3>
          <dl className="divide-y divide-line">
            {nav.map((n) => (
              <div key={n.to} className="flex items-center justify-between py-2 text-sm">
                <dt className="text-fg-2">{n.label}</dt>
                <dd><Keys keys={['g', n.key!]} /></dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  )
}
