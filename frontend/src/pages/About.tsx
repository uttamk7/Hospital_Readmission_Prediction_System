import { ArrowUpRight } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { RiskBadge } from '@/components/risk/RiskBadge'
import { Card } from '@/components/ui/Card'
import { ErrorState, LoadingBlock } from '@/components/ui/States'
import { int, pct } from '@/lib/format'
import { useAbout } from '@/lib/queries'

const PIPELINE = [
  { t: 'Cohort', d: 'Exclude encounters ending in death or hospice and invalid records. The label is readmission within 30 days.' },
  { t: 'Patient-grouped split', d: '80/20 split by patient, so nobody appears in both training and test data.' },
  { t: 'Features', d: 'Age midpoint, prior-visit totals, ICD-9 codes grouped into nine clinical groups, medication-change counts; one-hot encoding with rare levels pooled.' },
  { t: 'Tuning', d: 'Randomised search with stratified, patient-grouped five-fold cross-validation for each model; class weighting for the imbalance.' },
  { t: 'Calibration and threshold', d: 'Platt scaling on out-of-fold predictions. The operating threshold maximises Youden’s J out of fold — never on the test set.' },
  { t: 'Evaluation', d: 'ROC-AUC, PR-AUC, Brier score, recall and precision with 1,000-sample bootstrap intervals and paired AUC tests.' },
  { t: 'Explanation and audit', d: 'SHAP values globally and per patient, odds ratios for the logistic model, and subgroup performance by age, gender and race.' },
  { t: 'Serving', d: 'A versioned model registry behind an authenticated API with an audit log, batch scoring and this interface.' },
]

const REFS = [
  'Strack B. et al. (2014). Impact of HbA1c measurement on hospital readmission rates. BioMed Research International, 781670.',
  'Jencks S.F., Williams M.V., Coleman E.A. (2009). Rehospitalizations among patients in the Medicare fee-for-service program. NEJM 360:1418–1428.',
  'Kansagara D. et al. (2011). Risk prediction models for hospital readmission: a systematic review. JAMA 306(15):1688–1698.',
  'van Walraven C. et al. (2010). Derivation and validation of the LACE index. CMAJ 182(6):551–557.',
  'Lundberg S.M., Lee S.-I. (2017). A unified approach to interpreting model predictions. NeurIPS 30.',
  'Collins G.S. et al. (2015). The TRIPOD statement. Annals of Internal Medicine 162(1):55–63.',
]

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4 border-t border-line pt-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10">
      <h2 className="text-md font-semibold">{title}</h2>
      <div className="min-w-0 max-w-[72ch]">{children}</div>
    </section>
  )
}

export default function About() {
  const { data, isLoading, error, refetch } = useAbout()
  if (error) return <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>
  if (isLoading || !data) return <LoadingBlock rows={12} className="max-w-xl" />
  const c = data.cohort ?? {}
  const s = data.split ?? {}

  return (
    <div>
      <PageHeader title="How Thirty works" description="What the model is for, how it was built and evaluated, and where it falls short." />
      <div className="space-y-10">
        <Section title="Intended use">
          <p className="serif text-lg leading-relaxed text-fg">{data.intended_use}</p>
        </Section>

        <Section title="Data">
          <p className="text-base leading-relaxed text-fg-2">
            {data.dataset.name}.{' '}
            <a href={data.dataset.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-accent-ink hover:underline">
              UCI repository <ArrowUpRight className="size-3.5" strokeWidth={1.5} />
            </a>
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
            {[
              ['Raw encounters', int(c.raw_encounters)],
              ['Excluded (death, hospice)', int(c.removed_expired_or_hospice)],
              ['Final encounters', int(c.final_encounters)],
              ['Final patients', int(c.final_patients)],
              ['Training / test encounters', `${int(Number(s.n_train))} / ${int(Number(s.n_test))}`],
              ['Readmitted within 30 days', pct(Number(c.positive_rate), 1)],
            ].map(([k, v]) => (
              <div key={k} className="border-t border-line pt-2">
                <dt className="text-muted">{k}</dt>
                <dd className="num mt-0.5 text-md text-fg">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs leading-relaxed text-muted">{data.dataset.citation}</p>
        </Section>

        <Section title="Label and risk tiers">
          <p className="text-base leading-relaxed text-fg-2">{data.label_definition} {data.exclusions}</p>
          <dl className="mt-4 divide-y divide-line border-y border-line">
            {(['low', 'medium', 'high'] as const).map((t) => (
              <div key={t} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <dt><RiskBadge tier={t} size="sm" /></dt>
                <dd className="num text-sm text-fg-2">{data.risk_tiers[t]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-muted">
            {data.threshold_rationale}. Probabilities use {data.calibration.method.toLowerCase()} (slope <span className="num">{data.calibration.slope.toFixed(2)}</span>, intercept <span className="num">{data.calibration.intercept.toFixed(2)}</span>). Currently serving {data.active_model.display_name} <span className="num">{data.active_model.version}</span>.
          </p>
        </Section>

        <Section title="Method">
          <ol className="divide-y divide-line border-y border-line">
            {PIPELINE.map((p, i) => (
              <li key={p.t} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 py-3">
                <span className="num text-sm text-muted">{String(i + 1).padStart(2, '0')}</span>
                <div>
                  <p className="text-base font-medium text-fg">{p.t}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-fg-2">{p.d}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>

        <Section title="Limitations">
          <ul className="space-y-2.5">
            {data.limitations.map((l) => (
              <li key={l} className="flex gap-3 text-base leading-relaxed text-fg-2">
                <span className="mt-2.5 h-px w-3 shrink-0 bg-fg-2" aria-hidden />
                {l}
              </li>
            ))}
          </ul>
        </Section>

        <Section title="References">
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-fg-2 marker:text-muted">
            {REFS.map((r) => <li key={r}>{r}</li>)}
          </ol>
        </Section>
      </div>
    </div>
  )
}
