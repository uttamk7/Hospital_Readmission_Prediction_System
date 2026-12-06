import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from './Button'

export function Pagination({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 text-sm text-muted">
      <span>
        <span className="num">{total.toLocaleString()}</span> {total === 1 ? 'record' : 'records'} · page <span className="num">{page}</span> of <span className="num">{pages}</span>
      </span>
      <div className="flex gap-1">
        <Button variant="secondary" size="icon-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft strokeWidth={1.5} />
        </Button>
        <Button variant="secondary" size="icon-sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight strokeWidth={1.5} />
        </Button>
      </div>
    </div>
  )
}
