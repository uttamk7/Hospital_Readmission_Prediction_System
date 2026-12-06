import { cn } from '@/lib/utils'

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  className,
}: {
  value: T
  onChange: (v: T) => void
  tabs: { value: T; label: string; icon?: React.ReactNode }[]
  className?: string
}) {
  return (
    <div role="tablist" className={cn('flex max-w-full gap-5 overflow-x-auto border-b border-line', className)}>
      {tabs.map((t) => {
        const active = t.value === value
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            type="button"
            onClick={() => onChange(t.value)}
            className={cn(
              'relative -mb-px flex shrink-0 items-center gap-1.5 border-b-2 pt-1 pb-2.5 text-base transition-colors duration-150 [&_svg]:size-4',
              active ? 'border-fg font-medium text-fg' : 'border-transparent text-muted hover:text-fg',
            )}
          >
            {t.icon}
            {t.label}
          </button>
        )
      })}
    </div>
  )
}
