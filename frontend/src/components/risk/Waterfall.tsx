import { describeDriver } from '@/lib/plainLanguage'
import { buildWaterfall } from '@/lib/risk'
import type { Driver } from '@/lib/types'
import { cn } from '@/lib/utils'

const fmtPts = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)}`

/** Waterfall from the population base rate to this patient's estimate, in percentage points. */
export function Waterfall({ baseRate, probability, drivers, units }: { baseRate: number; probability: number; drivers: Driver[]; units: string }) {
  const labels = Object.fromEntries(drivers.map((d) => [d.feature, describeDriver(d)]))
  const steps = buildWaterfall(baseRate, probability, drivers, units, (f) => labels[f] ?? f)
  const max = Math.max(...steps.map((s) => Math.max(s.start, s.end)), 0.01) * 1.08

  return (
    <div>
      <ol className="divide-y divide-line" aria-label="How this estimate builds up from the average patient">
        {steps.map((s) => {
          const lo = Math.min(s.start, s.end) / max
          const width = Math.max(Math.abs(s.end - s.start) / max, 0.004)
          const isEnd = s.kind === 'base' || s.kind === 'total'
          const up = s.delta > 0
          return (
            <li key={s.key} className="grid grid-cols-[minmax(0,1fr)_72px_48px] items-center gap-3 py-2 sm:grid-cols-[minmax(0,1fr)_112px_52px]">
              <span className={cn('min-w-0 text-sm leading-snug', isEnd ? 'font-medium text-fg' : s.kind === 'other' ? 'text-muted italic' : 'text-fg-2')}>{s.label}</span>
              <span className="relative h-3.5">
                <span className="absolute inset-y-0 left-0 w-px bg-line-strong" />
                <span
                  className="absolute inset-y-0.5 rounded-[2px]"
                  style={{
                    left: `${lo * 100}%`,
                    width: `${width * 100}%`,
                    background: isEnd ? 'var(--fg-2)' : s.kind === 'other' ? 'var(--line-strong)' : up ? 'var(--up)' : 'var(--down)',
                  }}
                />
              </span>
              <span className={cn('num text-right text-sm', isEnd ? 'font-medium text-fg' : up ? 'text-high-ink' : 'text-accent-ink', s.kind === 'other' && 'text-muted')}>
                {isEnd ? `${(s.end * 100).toFixed(1)}%` : fmtPts(s.delta)}
              </span>
            </li>
          )
        })}
      </ol>
      <p className="mt-2 text-xs text-muted">Percentage-point change from the average patient. Approximate: derived from SHAP contributions of the six strongest factors.</p>
    </div>
  )
}
