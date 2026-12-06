import type { ReactNode } from 'react'

export function PageHeader({ title, description, meta, actions }: { title: ReactNode; description?: ReactNode; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {meta && <p className="mb-1.5 text-sm text-muted">{meta}</p>}
        <h1 className="serif text-xl font-medium text-fg sm:text-2xl">{title}</h1>
        {description && <p className="mt-2 max-w-[68ch] text-base leading-relaxed text-fg-2">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
