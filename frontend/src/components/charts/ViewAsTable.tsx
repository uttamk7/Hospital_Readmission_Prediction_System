import { useState, type ReactNode } from 'react'
import { Table, TableWrap, Td, Th, Tr } from '../ui/Table'

/** Wraps a chart with a toggle to show the same data as an accessible table. */
export function ViewAsTable({ children, columns, rows }: { children: ReactNode; columns: string[]; rows: (string | number)[][] }) {
  const [table, setTable] = useState(false)
  return (
    <div>
      {table ? (
        <TableWrap className="max-h-80 overflow-y-auto">
          <Table className="text-sm">
            <thead>
              <tr>{columns.map((c, i) => <Th key={c} numeric={i > 0}>{c}</Th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <Tr key={i}>{r.map((v, j) => <Td key={j} numeric={j > 0}>{v}</Td>)}</Tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      ) : (
        children
      )}
      <button type="button" onClick={() => setTable((t) => !t)} className="mt-3 text-xs text-muted underline-offset-4 hover:text-fg hover:underline">
        {table ? 'Show chart' : 'Show data as table'}
      </button>
    </div>
  )
}
