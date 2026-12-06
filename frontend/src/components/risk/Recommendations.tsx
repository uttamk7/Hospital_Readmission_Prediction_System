import { Check } from 'lucide-react'
import { useState } from 'react'
import type { Recommendation } from '@/lib/types'
import { cn } from '@/lib/utils'

const PRIORITY: Record<Recommendation['priority'], { label: string; className: string }> = {
  high: { label: 'High', className: 'text-high-ink' },
  medium: { label: 'Medium', className: 'text-med-ink' },
  low: { label: 'Routine', className: 'text-muted' },
}

/** Follow-up checklist. Ticks are local to the screen (not stored). */
export function RecommendationsList({ items }: { items: Recommendation[] }) {
  const [done, setDone] = useState<Record<string, boolean>>({})
  return (
    <div>
      <div className="mb-2 flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
        <h3 className="text-base font-semibold">Suggested follow-up</h3>
        <span className="text-xs text-muted">Suggested, not clinical guidance</span>
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {items.map((r) => {
          const checked = !!done[r.code]
          return (
            <li key={r.code}>
              <label className="flex cursor-pointer items-start gap-3 py-2.5">
                <input type="checkbox" className="peer sr-only" checked={checked} onChange={() => setDone((d) => ({ ...d, [r.code]: !d[r.code] }))} />
                <span
                  className={cn(
                    'mt-0.5 grid size-4 shrink-0 place-items-center rounded-[3px] border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus)]',
                    checked ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface',
                  )}
                  aria-hidden
                >
                  {checked && <Check className="size-3" strokeWidth={2.5} />}
                </span>
                <span className={cn('flex-1 text-sm leading-snug text-fg-2', checked && 'text-muted line-through')}>{r.text}</span>
                <span className={cn('shrink-0 text-xs font-medium', PRIORITY[r.priority].className)}>{PRIORITY[r.priority].label}</span>
              </label>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
