export const axisProps = {
  tickLine: false,
  axisLine: false,
  tick: { fontSize: 11 },
} as const

/** Evenly spaced "nice" ticks from 0 to just above max. */
export function niceTicks(max: number, target = 5): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const top = Math.ceil(max / step) * step
  const out: number[] = []
  for (let v = 0; v <= top + step / 2; v += step) out.push(+v.toFixed(6))
  return out
}

export const UNIT_TICKS = [0, 0.2, 0.4, 0.6, 0.8, 1]
export const fmtPct1 = (v: number) => `${(v * 100).toFixed(1)}%`
export const fmtPct0 = (v: number) => `${Math.round(v * 100)}%`
