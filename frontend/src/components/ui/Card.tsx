import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** A bordered surface. Use only when the content is a single unit (a chart, a form, a result). */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-lg border border-line bg-surface', className)} {...props} />
}

interface PanelProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  footnote?: ReactNode
  bodyClassName?: string
  /** "card" = bordered surface; "plain" = no box, a hairline under the header. */
  variant?: 'card' | 'plain'
}

export function Panel({ title, subtitle, actions, footnote, children, className, bodyClassName, variant = 'card', ...props }: PanelProps) {
  const plain = variant === 'plain'
  return (
    <section className={cn('flex min-w-0 flex-col', !plain && 'rounded-lg border border-line bg-surface', className)} {...props}>
      {(title || actions) && (
        <header className={cn('flex flex-wrap items-end justify-between gap-x-4 gap-y-2', plain ? 'border-b border-line pb-3' : 'px-5 pt-4')}>
          <div className="min-w-0">
            {title && <h2 className="text-md font-semibold tracking-[-0.005em] text-fg">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn('min-w-0 flex-1', plain ? 'pt-4' : 'px-5 pt-4 pb-5', bodyClassName)}>{children}</div>
      {footnote && (
        <footer className={cn('border-t border-line text-xs leading-relaxed text-muted', plain ? 'pt-3' : 'px-5 py-3')}>{footnote}</footer>
      )}
    </section>
  )
}
