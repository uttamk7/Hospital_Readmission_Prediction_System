import { cn } from '@/lib/utils'
import { DOT, polar, ringPath, ticks } from './geometry'

const TICKS = ticks()

interface MarkProps {
  size?: number
  /** Single-colour rendering (everything in currentColor). */
  mono?: boolean
  className?: string
  title?: string
}

/** The Thirty mark. Below 20px it switches to the simplified ring-and-dot form. */
export function LogoMark({ size = 24, mono = false, className, title = 'Thirty' }: MarkProps) {
  const accent = mono ? 'currentColor' : 'var(--accent)'
  const simple = size < 20
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role="img"
      aria-label={title}
      className={cn('shrink-0', className)}
    >
      {simple ? (
        <>
          <path d={ringPath(11, 30)} stroke="currentColor" strokeWidth={4} strokeLinecap="round" />
          <circle cx={polar(11, 108).x} cy={polar(11, 108).y} r={4.2} fill={accent} />
        </>
      ) : (
        <>
          {TICKS.map((t) => (
            <line
              key={t.day}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={t.emphasis ? accent : 'currentColor'}
              strokeOpacity={t.emphasis ? 1 : 0.5}
              strokeWidth={t.emphasis ? 1.9 : 1.5}
              strokeLinecap="round"
            />
          ))}
          <circle cx={DOT.x} cy={DOT.y} r={2.5} fill={accent} />
        </>
      )}
    </svg>
  )
}

interface LogoProps extends MarkProps {
  /** "mark" = symbol only; "wordmark" = symbol + name. */
  variant?: 'mark' | 'wordmark'
  descriptor?: boolean
}

export function Logo({ variant = 'wordmark', size = 24, mono, className, descriptor = false }: LogoProps) {
  if (variant === 'mark') return <LogoMark size={size} mono={mono} className={className} />
  return (
    <span className={cn('inline-flex items-center gap-2 text-fg', className)}>
      <LogoMark size={size} mono={mono} />
      <span className="flex flex-col leading-none">
        <span className="serif font-medium tracking-[-0.01em]" style={{ fontSize: Math.round(size * 0.86) }}>
          Thirty
        </span>
        {descriptor && <span className="mt-1 text-xs text-muted">Readmission risk, explained</span>}
      </span>
    </span>
  )
}

/** Empty-state drawing from the logo motif: an unmarked dial (nothing to show yet). */
export function EmptyDial({ size = 56, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden className={cn('text-faint', className)}>
      {TICKS.map((t) => (
        <line key={t.day} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="currentColor" strokeWidth={1.1} strokeLinecap="round" opacity={0.7} />
      ))}
      <circle cx={DOT.x} cy={DOT.y} r={1.6} stroke="currentColor" strokeWidth={1} />
    </svg>
  )
}
