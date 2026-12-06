import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

type Tone = 'neutral' | 'accent' | 'low' | 'med' | 'high' | 'outline'
const tones: Record<Tone, string> = {
  neutral: 'bg-sunken text-fg-2',
  accent: 'bg-accent-soft text-accent-ink',
  low: 'bg-low-soft text-low-ink',
  med: 'bg-med-soft text-med-ink',
  high: 'bg-high-soft text-high-ink',
  outline: 'border border-line-strong text-fg-2',
}

export function Badge({ tone = 'neutral', className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn('inline-flex h-5 items-center gap-1 rounded-sm px-1.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3', tones[tone], className)}
      {...props}
    />
  )
}
