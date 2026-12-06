import { Info } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Small definition tooltip, shown on hover and keyboard focus. */
export function InfoTip({ children, className, side = 'top' }: { children: ReactNode; className?: string; side?: 'top' | 'bottom' }) {
  const id = useId()
  return (
    <span className={cn('group relative inline-flex align-middle', className)}>
      <button type="button" aria-describedby={id} className="grid size-4 place-items-center rounded-full text-faint hover:text-fg focus-visible:text-fg" aria-label="Definition">
        <Info className="size-3.5" strokeWidth={1.5} />
      </button>
      <span
        role="tooltip"
        id={id}
        className={cn(
          'pointer-events-none invisible absolute left-1/2 z-40 w-64 -translate-x-1/2 rounded-md border border-line bg-surface px-3 py-2 text-xs leading-relaxed font-normal text-fg-2 normal-case opacity-0 shadow-overlay transition-opacity duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100',
          side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
        )}
      >
        {children}
      </span>
    </span>
  )
}
