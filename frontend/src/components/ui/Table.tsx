import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export function TableWrap({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('-mx-5 overflow-x-auto px-5', className)} {...props} />
}

export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return <table className={cn('w-full border-separate border-spacing-0 text-base', className)} {...props} />
}

interface ThProps extends ThHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean
  sort?: 'asc' | 'desc' | null
  onSort?: () => void
}

export function Th({ className, numeric, sort, onSort, children, ...props }: ThProps) {
  const content = onSort ? (
    <button type="button" onClick={onSort} className={cn('group inline-flex items-center gap-1 hover:text-fg', numeric && 'flex-row-reverse')}>
      {children}
      {sort === 'asc' ? <ArrowUp className="size-3" /> : sort === 'desc' ? <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-40 group-hover:opacity-100" />}
    </button>
  ) : (
    children
  )
  return (
    <th
      aria-sort={sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : undefined}
      className={cn(
        'sticky top-0 z-[1] border-b border-line bg-surface px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-muted first:pl-0 last:pr-0',
        numeric && 'text-right',
        className,
      )}
      {...props}
    >
      {content}
    </th>
  )
}

export function Td({ className, numeric, ...props }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td className={cn('border-b border-line px-3 py-2 align-middle first:pl-0 last:pr-0', numeric && 'num text-right', className)} {...props} />
}

export function Tr({ className, onClick, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      onClick={onClick}
      className={cn(onClick && 'cursor-pointer transition-colors duration-100 hover:bg-hover', '[&:last-child>td]:border-b-0', className)}
      {...props}
    />
  )
}

/** Relative time with the absolute timestamp available on hover/focus. */
export function Time({ iso, children }: { iso: string | null | undefined; children: ReactNode }) {
  if (!iso) return <span className="text-faint">—</span>
  const abs = new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <time dateTime={iso} title={abs} className="whitespace-nowrap">
      {children}
    </time>
  )
}
