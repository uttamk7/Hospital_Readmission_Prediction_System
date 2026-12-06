import { TIER_META } from '@/lib/format'
import type { RiskTier } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Shape encodes the tier as well as colour: hollow (low), half (medium), solid (high). */
export function TierGlyph({ tier, className }: { tier: RiskTier; className?: string }) {
  return (
    <svg viewBox="0 0 10 10" className={cn('size-2.5 shrink-0', className)} aria-hidden>
      {tier === 'low' && <circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.6" />}
      {tier === 'medium' && (
        <>
          <circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M5 1.4a3.6 3.6 0 0 1 0 7.2z" fill="currentColor" />
        </>
      )}
      {tier === 'high' && <circle cx="5" cy="5" r="4.4" fill="currentColor" />}
    </svg>
  )
}

const TONES: Record<RiskTier, string> = {
  low: 'bg-low-soft text-low-ink',
  medium: 'bg-med-soft text-med-ink',
  high: 'bg-high-soft text-high-ink',
}

export function RiskBadge({ tier, size = 'md', short, className }: { tier: RiskTier; size?: 'sm' | 'md' | 'lg'; short?: boolean; className?: string }) {
  const meta = TIER_META[tier]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-sm font-medium whitespace-nowrap',
        size === 'sm' && 'h-5 px-1.5 text-xs',
        size === 'md' && 'h-6 px-2 text-sm',
        size === 'lg' && 'h-7 px-2.5 text-base',
        TONES[tier],
        className,
      )}
      title={meta.description}
    >
      <TierGlyph tier={tier} />
      {short ? meta.short : meta.label}
    </span>
  )
}
