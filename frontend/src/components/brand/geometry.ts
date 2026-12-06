/**
 * Geometry of the Thirty mark: a dial of 30 radial ticks, one per day after discharge.
 * The first ARC_DAYS ticks are emphasised; a dot marks the day the arc ends —
 * a patient returning inside the 30-day window.
 */
export const DAYS = 30
export const ARC_DAYS = 9
export const CENTER = 16
const STEP = 360 / DAYS

export function polar(r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180
  return { x: +(CENTER + r * Math.cos(rad)).toFixed(3), y: +(CENTER + r * Math.sin(rad)).toFixed(3) }
}

export interface Tick {
  day: number
  x1: number
  y1: number
  x2: number
  y2: number
  emphasis: boolean
}

/** Ticks for days 1..30 (day 1 at 12 o'clock, clockwise). The dot replaces tick ARC_DAYS + 1. */
export function ticks(): Tick[] {
  const out: Tick[] = []
  for (let i = 0; i < DAYS; i++) {
    if (i === ARC_DAYS) continue
    const emphasis = i < ARC_DAYS
    // Uniform tick length (a dial, not a spinner); day 1 — discharge — is the long 12 o'clock mark.
    const a = polar(i === 0 ? 8.4 : 10.7, i * STEP)
    const b = polar(14, i * STEP)
    out.push({ day: i + 1, x1: a.x, y1: a.y, x2: b.x, y2: b.y, emphasis })
  }
  return out
}

export const DOT = polar(12.35, ARC_DAYS * STEP)

/** Simplified small-size mark: a ring with a gap at the return day, and the dot in the gap. */
export function ringPath(r = 11.5, gapDeg = 26): string {
  const dotDeg = ARC_DAYS * STEP
  const start = polar(r, dotDeg + gapDeg)
  const end = polar(r, dotDeg - gapDeg + 360)
  return `M ${start.x} ${start.y} A ${r} ${r} 0 1 1 ${end.x} ${end.y}`
}
