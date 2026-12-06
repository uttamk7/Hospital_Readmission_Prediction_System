import { AnimatePresence, motion } from 'framer-motion'
import { ChevronRight, Keyboard, LogOut, Menu, Monitor, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from 'lucide-react'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Logo, LogoMark } from '@/components/brand/Logo'
import { useAuth } from '@/lib/authContext'
import { useHealth } from '@/lib/queries'
import { useTheme, type ThemeChoice } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { CommandPalette } from './CommandPalette'
import { ALL_NAV, NAV_GROUPS, routeMeta } from './nav'
import { ShortcutSheet } from './ShortcutSheet'

const COLLAPSE_KEY = 'thirty.sidebar.collapsed'

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

function SidebarNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { user } = useAuth()
  return (
    <nav className="flex flex-col gap-5" aria-label="Main">
      {NAV_GROUPS.map((g) => {
        const items = g.items.filter((i) => !i.roles || (user && i.roles.includes(user.role)))
        if (!items.length) return null
        return (
          <div key={g.title}>
            {collapsed ? <div className="mx-3 mb-2 border-t border-line" /> : <p className="mb-1 px-3 text-xs text-faint">{g.title}</p>}
            <ul>
              {items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.to === '/'}
                    onClick={onNavigate}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'relative flex h-8 items-center gap-2.5 rounded-md px-3 text-base transition-colors duration-150',
                        collapsed && 'justify-center px-0',
                        isActive ? 'bg-hover font-medium text-fg' : 'text-fg-2 hover:bg-hover hover:text-fg',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-full bg-accent" aria-hidden />}
                        <item.icon className={cn('size-4 shrink-0', isActive ? 'text-fg' : 'text-muted')} strokeWidth={1.5} />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

function useClickOutside(ref: React.RefObject<HTMLElement | null>, onOutside: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onOutside()
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [ref, onOutside, active])
}

function UserMenu({ choice, setTheme, openShortcuts }: { choice: ThemeChoice; setTheme: (t: ThemeChoice) => void; openShortcuts: () => void }) {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useClickOutside(ref, close, open)
  if (!user) return null
  const initials = user.full_name.replace(/^Dr\.?\s*/, '').split(' ').filter(Boolean).slice(0, 2).map((s) => s[0]).join('').toUpperCase()
  const themes: { v: ThemeChoice; label: string; icon: typeof Sun }[] = [
    { v: 'system', label: 'System', icon: Monitor },
    { v: 'light', label: 'Light', icon: Sun },
    { v: 'dark', label: 'Dark', icon: Moon },
  ]
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="grid size-8 place-items-center rounded-full border border-line-strong bg-surface-2 text-xs font-semibold text-fg-2 hover:border-faint"
        aria-label={`Account: ${user.full_name}`}
      >
        {initials}
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-40 mt-2 w-64 rounded-lg border border-line bg-surface p-1.5 shadow-overlay">
          <div className="px-2.5 pt-1.5 pb-2.5">
            <p className="truncate text-base font-medium">{user.full_name}</p>
            <p className="truncate text-sm text-muted">{user.email}</p>
            <p className="mt-1 text-xs text-muted capitalize">{user.role}</p>
          </div>
          <div className="border-t border-line px-2.5 py-2.5">
            <p className="mb-1.5 text-xs text-muted">Theme</p>
            <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Theme">
              {themes.map((t) => (
                <button
                  key={t.v}
                  type="button"
                  role="radio"
                  aria-checked={choice === t.v}
                  onClick={() => setTheme(t.v)}
                  className={cn(
                    'flex h-8 items-center justify-center gap-1.5 rounded-md border text-sm',
                    choice === t.v ? 'border-fg text-fg' : 'border-line text-muted hover:text-fg',
                  )}
                >
                  <t.icon className="size-3.5" strokeWidth={1.5} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="border-t border-line pt-1">
            <button type="button" role="menuitem" onClick={() => { close(); openShortcuts() }} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-sm text-fg-2 hover:bg-hover">
              <Keyboard className="size-4 text-muted" strokeWidth={1.5} /> Keyboard shortcuts
              <kbd className="num ml-auto text-xs text-faint">?</kbd>
            </button>
            <button type="button" role="menuitem" onClick={logout} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-sm text-fg-2 hover:bg-hover">
              <LogOut className="size-4 text-muted" strokeWidth={1.5} /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function ModelPill() {
  const { data, isError } = useHealth()
  const ok = !isError && data?.status === 'ok'
  const env = data?.environment ? data.environment.charAt(0).toUpperCase() + data.environment.slice(1) : '…'
  return (
    <span
      className="hidden h-7 items-center gap-2 rounded-md border border-line px-2.5 text-sm text-fg-2 md:inline-flex"
      title={ok ? 'API healthy and model loaded' : 'API unavailable or model not loaded'}
    >
      <span className={cn('size-1.5 rounded-full', ok ? 'bg-accent' : 'bg-high')} aria-hidden />
      <span className="text-muted">{isError ? 'Offline' : env}</span>
      {data?.model && (
        <>
          <span className="text-faint">·</span>
          <span>
            {data.model.display_name} <span className="num text-muted">{data.model.version}</span>
          </span>
        </>
      )}
    </span>
  )
}

function isTyping(el: EventTarget | null) {
  const t = el as HTMLElement | null
  if (!t) return false
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)
}

export function AppShell() {
  const { choice, setChoice } = useTheme()
  const { hasRole } = useAuth()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const location = useLocation()
  const navigate = useNavigate()
  const meta = routeMeta(location.pathname)
  const pending = useRef<number | null>(null)

  useEffect(() => {
    document.title = meta.title
  }, [meta.title])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      if (e.key === '?') {
        e.preventDefault()
        setKeysOpen(true)
        return
      }
      if (e.key === 'g') {
        pending.current = window.setTimeout(() => (pending.current = null), 900)
        return
      }
      if (pending.current !== null) {
        window.clearTimeout(pending.current)
        pending.current = null
        const target = ALL_NAV.find((n) => n.key === e.key.toLowerCase())
        if (target && (!target.roles || hasRole(...target.roles))) {
          e.preventDefault()
          navigate(target.to)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, hasRole])

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !c
    })
  }

  return (
    <div className="min-h-dvh bg-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-overlay">
        Skip to content
      </a>

      <div className="flex min-h-dvh">
        {/* Desktop sidebar */}
        <aside
          className={cn(
            'no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface-2 transition-[width] duration-150 lg:flex',
            collapsed ? 'w-14' : 'w-56',
          )}
        >
          <div className={cn('flex h-14 items-center', collapsed ? 'justify-center' : 'px-4')}>
            <Link to="/" aria-label="Thirty home" className="rounded-md">
              {collapsed ? <LogoMark size={24} /> : <Logo size={24} />}
            </Link>
          </div>
          <div className={cn('min-h-0 flex-1 overflow-y-auto pt-3 pb-4', collapsed ? 'px-2' : 'px-2.5')}>
            <SidebarNav collapsed={collapsed} />
          </div>
          <div className={cn('border-t border-line p-2', collapsed && 'flex justify-center')}>
            <button
              type="button"
              onClick={toggleCollapsed}
              className={cn('flex h-8 items-center gap-2.5 rounded-md px-3 text-sm text-muted hover:bg-hover hover:text-fg', collapsed ? 'w-8 justify-center px-0' : 'w-full')}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : undefined}
            >
              {collapsed ? <PanelLeftOpen className="size-4" strokeWidth={1.5} /> : <PanelLeftClose className="size-4" strokeWidth={1.5} />}
              {!collapsed && 'Collapse'}
            </button>
          </div>
        </aside>

        {/* Mobile drawer */}
        <AnimatePresence>
          {mobileOpen && (
            <div className="fixed inset-0 z-40 lg:hidden">
              <motion.div className="absolute inset-0 bg-[var(--scrim)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onClick={() => setMobileOpen(false)} />
              <motion.aside
                initial={{ x: -24, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: -24, opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="absolute inset-y-0 left-0 flex w-64 max-w-[85vw] flex-col border-r border-line bg-surface shadow-overlay"
              >
                <div className="flex h-14 items-center justify-between px-4">
                  <Logo size={24} />
                  <button type="button" onClick={() => setMobileOpen(false)} className="grid size-8 place-items-center rounded-md text-muted hover:bg-hover" aria-label="Close menu">
                    <X className="size-4" strokeWidth={1.5} />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pt-3 pb-4">
                  <SidebarNav onNavigate={() => setMobileOpen(false)} />
                </div>
              </motion.aside>
            </div>
          )}
        </AnimatePresence>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-20 border-b border-line bg-bg">
            <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
              <button type="button" onClick={() => setMobileOpen(true)} className="-ml-1.5 grid size-8 place-items-center rounded-md text-fg-2 hover:bg-hover lg:hidden" aria-label="Open menu">
                <Menu className="size-5" strokeWidth={1.5} />
              </button>
              <Link to="/" className="lg:hidden" aria-label="Thirty home">
                <LogoMark size={22} />
              </Link>
              <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
                {meta.trail.map((c, i) => (
                  <Fragment key={i}>
                    {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-faint" strokeWidth={1.5} />}
                    {c.to ? (
                      <Link to={c.to} className="truncate text-muted hover:text-fg">{c.label}</Link>
                    ) : (
                      <span className={cn('truncate', i === meta.trail.length - 1 ? 'font-medium text-fg' : 'text-muted')} aria-current={i === meta.trail.length - 1 ? 'page' : undefined}>
                        {c.label}
                      </span>
                    )}
                  </Fragment>
                ))}
              </nav>
              <div className="ml-auto flex items-center gap-2">
                <ModelPill />
                <button
                  type="button"
                  onClick={() => setPaletteOpen(true)}
                  className="flex h-8 items-center gap-2 rounded-md border border-line px-2.5 text-sm text-muted hover:border-line-strong hover:text-fg"
                  aria-label="Open command menu"
                >
                  <Search className="size-3.5" strokeWidth={1.5} />
                  <span className="hidden sm:inline">Search</span>
                  <kbd className="num hidden text-xs text-faint sm:inline">⌘K</kbd>
                </button>
                <button type="button" onClick={() => setKeysOpen(true)} className="hidden size-8 place-items-center rounded-md text-sm text-muted hover:bg-hover hover:text-fg sm:grid" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">
                  ?
                </button>
                <UserMenu choice={choice} setTheme={setChoice} openShortcuts={() => setKeysOpen(true)} />
              </div>
            </div>
          </header>

          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1320px] flex-1 px-4 pt-8 pb-12 outline-none sm:px-6 lg:px-8">
            <Outlet />
          </main>

          <footer className="no-print mx-auto flex w-full max-w-[1320px] flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-4 text-xs text-muted sm:px-6 lg:px-8">
            <span>Research prototype for an academic capstone. Not a medical device and not for clinical decision-making.</span>
            <span>Thirty · UCI Diabetes 130-US Hospitals data</span>
          </footer>
        </div>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} setTheme={setChoice} openShortcuts={() => setKeysOpen(true)} />
      <ShortcutSheet open={keysOpen} onClose={() => setKeysOpen(false)} />
    </div>
  )
}
