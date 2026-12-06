import { pct } from '@/lib/format'
import { scaleMax, scalePosition } from '@/lib/risk'
import type { RiskTier } from '@/lib/types'

interface Props {
  probability: number
  threshold: number
  highMin: number
  baseRate: number
  tier: RiskTier
}

const TIER_COLOR: Record<RiskTier, string> = { low: 'var(--low)', medium: 'var(--med)', high: 'var(--high)' }

/** Anchor a label at x% without running off either edge of the scale. */
function anchor(x: number, prefer: 'start' | 'end' | 'center' = 'center'): React.CSSProperties {
  // Labels are ~100px wide; on a ~300px phone scale that is a third of the width.
  if (x < (prefer === 'end' ? 34 : 18)) return { left: 0 }
  if (x > (prefer === 'start' ? 66 : 82)) return { right: 0 }
  if (prefer === 'end') return { right: `${100 - x}%`, paddingRight: 6 }
  if (prefer === 'start') return { left: `${x}%`, paddingLeft: 6 }
  return { left: `${x}%`, transform: 'translateX(-50%)' }
}

/** Horizontal risk scale: tier bands with cut-offs, base-rate and threshold markers, and the patient's position. */
export function RiskScale({ probability, threshold, highMin, baseRate, tier }: Props) {
  const max = scaleMax(probability)
  const at = (v: number) => scalePosition(v, max)
  const bands = [
    { tier: 'low' as const, from: 0, to: threshold },
    { tier: 'medium' as const, from: threshold, to: highMin },
    { tier: 'high' as const, from: highMin, to: max },
  ]
  const patient = at(probability)
  const xT = at(threshold)
  const xH = at(highMin)
  const xB = at(baseRate)

  return (
    <figure className="m-0" aria-label={`Risk scale: this patient ${pct(probability, 1)}; threshold ${pct(threshold, 1)}; high risk from ${pct(highMin, 1)}; average ${pct(baseRate, 1)}`}>
      <div className="relative h-8">
        <div className="absolute bottom-0 flex flex-col items-center" style={{ left: `${patient}%`, transform: 'translateX(-50%)' }} data-testid="patient-marker">
          <span className="num rounded-sm bg-fg px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-bg">{pct(probability, 1)}</span>
          <svg width="10" height="5" viewBox="0 0 10 5" className="text-fg" aria-hidden>
            <path d="M0 0h10L5 5z" fill="currentColor" />
          </svg>
        </div>
      </div>
      <div className="relative flex h-2.5 overflow-hidden rounded-[3px]">
        {bands.map((b) => (
          <div key={b.tier} className="h-full" style={{ width: `${at(b.to) - at(b.from)}%`, background: TIER_COLOR[b.tier], opacity: b.tier === tier ? 0.9 : 0.25 }} />
        ))}
        <div className="absolute inset-y-0 w-0.5 bg-fg" style={{ left: `calc(${patient}% - 1px)` }} />
      </div>
      <div className="relative h-11 text-xs text-muted">
        {/* cut-offs */}
        <div className="absolute top-0 h-1.5 w-px bg-fg-2" style={{ left: `${xT}%` }} />
        <div className="absolute top-0 h-1.5 w-px bg-fg-2" style={{ left: `${xH}%` }} />
        <span className="absolute top-1.5 whitespace-nowrap" style={anchor(xT, 'end')}>
          Threshold <span className="num text-fg-2">{pct(threshold, 1)}</span>
        </span>
        <span className="absolute top-1.5 whitespace-nowrap" style={anchor(xH, 'start')}>
          High from <span className="num text-fg-2">{pct(highMin, 1)}</span>
        </span>
        {/* population average */}
        <div className="absolute top-0 h-6 border-l border-dashed border-faint" style={{ left: `${xB}%` }} />
        <span className="absolute top-6 whitespace-nowrap" style={anchor(xB, 'start')}>
          Average patient <span className="num text-fg-2">{pct(baseRate, 1)}</span>
        </span>
        <span className="num absolute top-6 right-0 text-faint">{pct(max)}</span>
      </div>
    </figure>
  )
}
