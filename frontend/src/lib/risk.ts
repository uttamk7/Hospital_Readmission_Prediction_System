import type { Driver } from './types'

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const logit = (p: number) => {
  const q = clamp(p, 1e-6, 1 - 1e-6)
  return Math.log(q / (1 - q))
}
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))

/** Upper end of the risk scale: 50%, extended in 10-point steps when a patient is above it. */
export function scaleMax(p: number): number {
  return p <= 0.5 ? 0.5 : Math.min(1, Math.ceil((p + 0.02) * 10) / 10)
}

/** Position (0–100, as a CSS percentage) of a probability on a 0..max scale. */
export function scalePosition(p: number, max: number): number {
  return +(clamp(p / max) * 100).toFixed(3)
}

export interface WaterfallStep {
  key: string
  label: string
  /** Probability before / after this step (0–1). */
  start: number
  end: number
  delta: number
  kind: 'base' | 'driver' | 'other' | 'total'
}

/**
 * Walk from the population base rate to this patient's probability.
 * SHAP contributions are added on their native scale (log-odds or probability) and
 * converted to percentage-point steps; whatever the top drivers don't explain is shown
 * as "Other factors", so the steps always sum exactly to the patient's probability.
 */
export function buildWaterfall(
  baseRate: number,
  probability: number,
  drivers: Pick<Driver, 'feature' | 'contribution'>[],
  units: string,
  labelFor: (feature: string) => string,
): WaterfallStep[] {
  const logOdds = units !== 'probability'
  const steps: WaterfallStep[] = [{ key: 'base', label: 'Average patient', start: 0, end: baseRate, delta: baseRate, kind: 'base' }]
  let cum = logOdds ? logit(baseRate) : baseRate
  let prob = baseRate
  for (const d of drivers) {
    cum += d.contribution
    const next = logOdds ? sigmoid(cum) : clamp(cum)
    steps.push({ key: d.feature, label: labelFor(d.feature), start: prob, end: next, delta: next - prob, kind: 'driver' })
    prob = next
  }
  const rest = probability - prob
  if (Math.abs(rest) >= 0.0005) steps.push({ key: 'other', label: 'All other factors', start: prob, end: probability, delta: rest, kind: 'other' })
  steps.push({ key: 'total', label: 'This patient', start: 0, end: probability, delta: probability, kind: 'total' })
  return steps
}

/** The one-sentence summary that leads the result. */
export function riskNarrative(probability: number, baseRate: number): string {
  const pct = Math.round(probability * 100)
  const rr = baseRate > 0 ? probability / baseRate : 1
  let comparison: string
  if (rr >= 1.15) {
    const mult = rr >= 1.95 ? `${Math.round(rr)}×` : `${rr.toFixed(1)}×`
    comparison = `about ${mult} the average patient in this population`
  } else if (rr <= 0.87) {
    comparison = `below the ${Math.round(baseRate * 100)}% average for this population`
  } else {
    comparison = `close to the ${Math.round(baseRate * 100)}% average for this population`
  }
  return `${pct}% estimated chance of readmission within 30 days, ${comparison}.`
}

export function percentileSentence(percentile: number | null | undefined): string | null {
  if (percentile === null || percentile === undefined) return null
  const p = Math.round(percentile)
  if (p >= 50) return `Higher than ${Math.min(p, 99)}% of patients in the test set`
  return `Lower than ${Math.min(100 - p, 99)}% of patients in the test set`
}
