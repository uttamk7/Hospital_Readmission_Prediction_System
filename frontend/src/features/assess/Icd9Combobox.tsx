import { Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Input } from '@/components/ui/Field'
import { useIcd9 } from '@/lib/queries'
import { cn } from '@/lib/utils'

function useDebounced<T>(v: T, ms = 200) {
  const [d, setD] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return d
}

interface Props {
  id: string
  value: string
  onChange: (v: string) => void
  onBlur?: () => void
  invalid?: boolean
  placeholder?: string
}

export function Icd9Combobox({ id, value, onChange, onBlur, invalid, placeholder }: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const q = useDebounced(value)
  const { data = [] } = useIcd9(q)
  const listId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const exact = data.find((o) => o.code.toLowerCase() === value.trim().toLowerCase())

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const pick = (code: string) => {
    onChange(code)
    setOpen(false)
  }

  return (
    <div ref={wrapRef} className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" strokeWidth={1.5} />
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid}
        autoComplete="off"
        value={value}
        placeholder={placeholder ?? 'Code or description'}
        className="pr-28 pl-9"
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (!open || !data.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(data.length - 1, a + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(0, a - 1))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(data[active].code)
          } else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {exact && (
        <Badge tone="neutral" className="absolute top-1/2 right-2 max-w-28 -translate-y-1/2 truncate">
          {exact.group}
        </Badge>
      )}
      {open && data.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-overlay">
          {data.map((o, i) => (
            <li key={o.code} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o.code)}
                aria-label={`${o.code}: ${o.description}`}
                className={cn('flex w-full items-start gap-3 rounded-[4px] px-2.5 py-1.5 text-left', i === active && 'bg-hover')}
              >
                <span className="num mt-px w-14 shrink-0 text-sm text-fg">{o.code}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-fg-2">{o.description}</span>
                  <span className="text-xs text-muted">{o.group} · <span className="num">{o.count.toLocaleString()}</span> encounters</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
