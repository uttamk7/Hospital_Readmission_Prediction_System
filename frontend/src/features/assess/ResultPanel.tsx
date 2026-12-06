import { Printer, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { RecommendationsList } from '@/components/risk/Recommendations'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { RiskScale } from '@/components/risk/RiskScale'
import { Waterfall } from '@/components/risk/Waterfall'
import { Button } from '@/components/ui/Button'
import { dateTime, pct } from '@/lib/format'
import { percentileSentence, riskNarrative } from '@/lib/risk'
import type { Prediction } from '@/lib/types'

export function PercentileStrip({ percentile }: { percentile: number | null }) {
  const sentence = percentileSentence(percentile)
  if (!sentence || percentile === null) return null
  const p = Math.max(0, Math.min(100, percentile))
  return (
    <div>
      <p className="text-sm text-fg-2">{sentence}</p>
      <div className="relative mt-2 h-1 rounded-full bg-sunken" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded-full bg-line-strong" style={{ width: `${p}%` }} />
        <div className="absolute -top-1 h-3 w-0.5 rounded-full bg-fg" style={{ left: `calc(${p}% - 1px)` }} />
      </div>
      <div className="num mt-1 flex justify-between text-xs text-faint">
        <span>0</span>
        <span>50th</span>
        <span>100th percentile</span>
      </div>
    </div>
  )
}

export function ResultPanel({ result }: { result: Prediction }) {
  return (
    <article className="space-y-7" aria-live="polite">
      <header>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <RiskBadge tier={result.risk_tier} />
          {result.patient_ref && <span className="num text-sm text-muted">{result.patient_ref}</span>}
        </div>
        <p className="serif text-lg leading-snug text-fg sm:text-[22px] sm:leading-[30px]" data-testid="risk-narrative">
          {riskNarrative(result.probability, result.base_rate)}
        </p>
      </header>

      <RiskScale probability={result.probability} threshold={result.threshold} highMin={result.high_risk_min} baseRate={result.base_rate} tier={result.risk_tier} />

      <PercentileStrip percentile={result.percentile} />

      <section className="print-avoid-break">
        <h3 className="mb-1 text-base font-semibold">What drives this estimate</h3>
        <Waterfall baseRate={result.base_rate} probability={result.probability} drivers={result.drivers} units={result.shap_units} />
      </section>

      <section className="print-avoid-break">
        <RecommendationsList items={result.recommendations} />
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <p className="num text-xs text-muted">
          {result.model.display_name} {result.model.version} · threshold {pct(result.threshold, 1)} · {result.latency_ms < 1 ? '<1' : Math.round(result.latency_ms)} ms · {dateTime(result.created_at)}
        </p>
        <div className="no-print flex gap-2">
          {result.patient_ref && (
            <Link to={`/patients/${encodeURIComponent(result.patient_ref)}`}>
              <Button variant="ghost" size="sm"><UserRound strokeWidth={1.5} /> Patient record</Button>
            </Link>
          )}
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer strokeWidth={1.5} /> Print summary
          </Button>
        </div>
      </footer>
    </article>
  )
}
