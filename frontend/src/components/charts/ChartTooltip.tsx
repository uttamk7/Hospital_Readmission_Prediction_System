import type { ReactNode } from 'react'

interface Item {
  name?: string | number
  value?: number | string | (number | string)[] | null
  color?: string
  dataKey?: string | number
  payload?: Record<string, unknown>
}

interface Props {
  active?: boolean
  payload?: Item[]
  label?: string | number
  labelFormatter?: (label: string | number) => ReactNode
  valueFormatter?: (v: number, name: string) => ReactNode
}

export function ChartTooltip({ active, payload, label, labelFormatter, valueFormatter }: Props) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-36 rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-overlay">
      {label !== undefined && label !== '' && <p className="mb-1.5 font-medium text-fg">{labelFormatter ? labelFormatter(label) : label}</p>}
      <ul className="space-y-1">
        {payload
          .filter((p) => p.value !== null && p.value !== undefined)
          .map((p, i) => (
            <li key={i} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted">
                <span className="h-0.5 w-2.5 rounded-full" style={{ background: p.color }} />
                {p.name}
              </span>
              <span className="num text-fg">
                {typeof p.value === 'number' ? (valueFormatter ? valueFormatter(p.value, String(p.name)) : p.value.toLocaleString()) : String(p.value)}
              </span>
            </li>
          ))}
      </ul>
    </div>
  )
}
