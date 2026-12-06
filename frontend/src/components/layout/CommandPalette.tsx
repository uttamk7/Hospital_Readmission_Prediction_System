import { AnimatePresence, motion } from 'framer-motion'
import { CornerDownLeft, Keyboard, LogOut, Monitor, Moon, Search, Sun } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/lib/authContext'
import type { ThemeChoice } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { ALL_NAV } from './nav'

interface Action {
  id: string
  label: string
  hint: string
  group: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  run: () => void
}

interface Props {
  open: boolean
  onClose: () => void
  setTheme: (t: ThemeChoice) => void
  openShortcuts: () => void
}

export function CommandPalette({ open, onClose, setTheme, openShortcuts }: Props) {
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)

  const actions = useMemo<Action[]>(() => {
    const nav = ALL_NAV.filter((n) => !n.roles || (user && n.roles.includes(user.role))).map((n) => ({
      id: n.to,
      label: n.label,
      hint: `${n.description} ${n.keywords ?? ''}`,
      group: 'Go to',
      icon: n.icon,
      run: () => navigate(n.to),
    }))
    return [
      ...nav,
      { id: 'light', label: 'Use light theme', hint: 'appearance', group: 'Preferences', icon: Sun, run: () => setTheme('light') },
      { id: 'dark', label: 'Use dark theme', hint: 'appearance', group: 'Preferences', icon: Moon, run: () => setTheme('dark') },
      { id: 'system', label: 'Match system theme', hint: 'appearance auto', group: 'Preferences', icon: Monitor, run: () => setTheme('system') },
      { id: 'keys', label: 'Keyboard shortcuts', hint: 'help', group: 'Preferences', icon: Keyboard, run: openShortcuts },
      { id: 'logout', label: 'Sign out', hint: 'logout', group: 'Account', icon: LogOut, run: logout },
    ]
  }, [user, navigate, setTheme, openShortcuts, logout])

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return actions
    return actions.filter((a) => `${a.label} ${a.hint}`.toLowerCase().includes(s))
  }, [actions, q])

  const close = () => {
    setQ('')
    setIdx(0)
    onClose()
  }
  const run = (a?: Action) => {
    if (!a) return
    close()
    a.run()
  }

  let lastGroup = ''
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[14vh]">
          <motion.div className="absolute inset-0 bg-[var(--scrim)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} onClick={close} />
          <motion.div
            role="dialog"
            aria-label="Command menu"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="relative w-full max-w-lg overflow-hidden rounded-lg border border-line bg-surface shadow-overlay"
          >
            <div className="flex items-center gap-2.5 border-b border-line px-4">
              <Search className="size-4 text-muted" strokeWidth={1.5} />
              <input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  setIdx(0)
                }}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setIdx((i) => Math.min(filtered.length - 1, i + 1))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setIdx((i) => Math.max(0, i - 1))
                  } else if (e.key === 'Enter') run(filtered[idx])
                  else if (e.key === 'Escape') close()
                }}
                placeholder="Go to a page or run a command"
                className="h-12 flex-1 bg-transparent text-md text-fg outline-none placeholder:text-faint"
                aria-label="Search commands"
              />
            </div>
            <ul className="max-h-80 overflow-y-auto p-1.5" role="listbox">
              {filtered.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No matching commands</li>}
              {filtered.map((a, i) => {
                const header = a.group !== lastGroup
                lastGroup = a.group
                return (
                  <li key={a.id} role="option" aria-selected={i === idx}>
                    {header && <p className="px-2.5 pt-2 pb-1 text-xs text-muted">{a.group}</p>}
                    <button
                      type="button"
                      onMouseEnter={() => setIdx(i)}
                      onClick={() => run(a)}
                      className={cn('flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-base', i === idx ? 'bg-hover text-fg' : 'text-fg-2')}
                    >
                      <a.icon className="size-4 text-muted" strokeWidth={1.5} />
                      <span className="flex-1">{a.label}</span>
                      {i === idx && <CornerDownLeft className="size-3.5 text-faint" strokeWidth={1.5} />}
                    </button>
                  </li>
                )
              })}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
