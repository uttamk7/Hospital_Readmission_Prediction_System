import type { RiskTier } from './types'

/** 0.3127 -> "31%" (whole percent avoids false precision for clinicians). */
export function pct(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return `${(v * 100).toFixed(digits)}%`
}

export function num(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return v.toFixed(digits)
}

export function int(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return Math.round(v).toLocaleString('en-US')
}

export function ci(range: number[] | undefined, digits = 3): string {
  if (!range || range.length < 2) return ''
  return `[${range[0].toFixed(digits)}, ${range[1].toFixed(digits)}]`
}

export function pValue(p: number | null | undefined): string {
  if (p === null || p === undefined) return '—'
  if (p < 0.001) return '< 0.001'
  return p.toFixed(3)
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function shortDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`
  return `${Math.floor(diff / 86400)} d ago`
}

export function ageLabel(bracket: string | null | undefined): string {
  if (!bracket) return '—'
  return bracket.replace('[', '').replace(')', '').replace('-', '–')
}

export const TIER_META: Record<RiskTier, { label: string; short: string; color: string; ink: string; soft: string; description: string }> = {
  low: { label: 'Low risk', short: 'Low', color: 'var(--low)', ink: 'var(--low-ink)', soft: 'var(--low-soft)', description: 'Below the operating threshold' },
  medium: { label: 'Medium risk', short: 'Medium', color: 'var(--med)', ink: 'var(--med-ink)', soft: 'var(--med-soft)', description: 'Above the threshold, below the top decile' },
  high: { label: 'High risk', short: 'High', color: 'var(--high)', ink: 'var(--high-ink)', soft: 'var(--high-soft)', description: 'Top decile of predicted risk' },
}

export function tierFor(p: number, threshold: number, highMin: number): RiskTier {
  if (p >= highMin) return 'high'
  if (p >= threshold) return 'medium'
  return 'low'
}

export const MODEL_ORDER = ['logreg', 'random_forest', 'grad_boost', 'xgboost', 'catboost', 'mlp', 'ft_transformer', 'ensemble']

export const MODEL_SHORT: Record<string, string> = {
  logreg: 'LR', random_forest: 'RF', grad_boost: 'GB', xgboost: 'XGB', catboost: 'CatB', mlp: 'MLP', ft_transformer: 'FT-T', ensemble: 'Stack',
}

/** Model families, for grouping in tables and pickers. */
export const MODEL_FAMILY: Record<string, string> = {
  logreg: 'Classical', random_forest: 'Classical', grad_boost: 'Boosting', xgboost: 'Boosting', catboost: 'Boosting',
  mlp: 'Deep learning', ft_transformer: 'Deep learning', ensemble: 'Ensemble',
}

/** Calm, distinguishable model hues, theme-aware via CSS variables. */
export function modelColor(name: string): string {
  return MODEL_ORDER.includes(name) ? `var(--m-${name})` : 'var(--muted)'
}

export function longDate(d = new Date()): string {
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

/** Human label for an API 422 `loc` array, e.g. ["body","time_in_hospital"] -> "time_in_hospital". */
export function fieldFromLoc(loc: (string | number)[]): string | null {
  const parts = loc.filter((p) => p !== 'body')
  return parts.length ? String(parts[parts.length - 1]) : null
}
