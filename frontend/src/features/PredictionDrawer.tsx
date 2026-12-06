import { Link } from 'react-router-dom'
import { RecommendationsList } from '@/components/risk/Recommendations'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { RiskScale } from '@/components/risk/RiskScale'
import { Waterfall } from '@/components/risk/Waterfall'
import { Modal } from '@/components/ui/Modal'
import { ErrorState, LoadingBlock } from '@/components/ui/States'
import { PercentileStrip } from '@/features/assess/ResultPanel'
import { dateTime, pct } from '@/lib/format'
import { usePredictionDetail } from '@/lib/queries'
import { riskNarrative } from '@/lib/risk'

const HIDE = new Set(['patient_ref'])

export function PredictionDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data, isLoading, error } = usePredictionDetail(id)
  return (
    <Modal
      open={id !== null}
      onClose={onClose}
      variant="drawer"
      title={data ? (data.patient_ref ?? `Prediction ${data.id}`) : 'Prediction'}
      subtitle={data ? `${data.source === 'batch' ? 'Batch' : 'Single'} assessment · ${dateTime(data.created_at)} · ${data.user_name ?? 'system'}` : undefined}
    >
      {isLoading ? (
        <LoadingBlock rows={8} />
      ) : error ? (
        <ErrorState error={error} />
      ) : data ? (
        <div className="space-y-7">
          <div>
            <RiskBadge tier={data.risk_tier} />
            <p className="serif mt-3 text-lg leading-snug">{riskNarrative(data.probability, data.base_rate)}</p>
          </div>
          <RiskScale probability={data.probability} threshold={data.threshold} highMin={data.high_risk_min} baseRate={data.base_rate} tier={data.risk_tier} />
          <PercentileStrip percentile={data.percentile} />
          <section>
            <h3 className="mb-1 text-base font-semibold">What drives this estimate</h3>
            <Waterfall baseRate={data.base_rate} probability={data.probability} drivers={data.drivers} units={data.shap_units} />
          </section>
          <RecommendationsList items={data.recommendations} />
          <section>
            <h3 className="mb-2 text-base font-semibold">Encounter details</h3>
            <dl className="grid grid-cols-1 gap-x-6 border-y border-line py-2 text-sm sm:grid-cols-2">
              {Object.entries(data.input)
                .filter(([k, v]) => !HIDE.has(k) && v !== 'No' && v !== '?' && v !== 'Missing')
                .map(([k, v]) => (
                  <div key={k} className="flex min-w-0 justify-between gap-3 py-1">
                    <dt className="truncate text-muted">{k.replace(/_/g, ' ')}</dt>
                    <dd className="num truncate text-fg">{String(v)}</dd>
                  </div>
                ))}
            </dl>
            <p className="mt-2 text-xs text-muted">Medications not prescribed and empty diagnoses are omitted.</p>
          </section>
          <p className="num border-t border-line pt-3 text-xs text-muted">
            {data.model.display_name} {data.model.version} · threshold {pct(data.threshold, 1)}
            {data.patient_ref && (
              <>
                {' · '}
                <Link to={`/patients/${encodeURIComponent(data.patient_ref)}`} onClick={onClose} className="font-sans text-accent-ink hover:underline">
                  Patient record
                </Link>
              </>
            )}
          </p>
        </div>
      ) : null}
    </Modal>
  )
}
