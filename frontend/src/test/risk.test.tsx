import { render, screen } from '@testing-library/react'
import { RiskScale } from '@/components/risk/RiskScale'
import { describeDriver } from '@/lib/plainLanguage'
import { buildWaterfall, percentileSentence, riskNarrative, scaleMax, scalePosition } from '@/lib/risk'

describe('risk scale', () => {
  it('uses a 0–50% scale, extending only when the patient is above it', () => {
    expect(scaleMax(0.31)).toBe(0.5)
    expect(scaleMax(0.5)).toBe(0.5)
    expect(scaleMax(0.63)).toBe(0.7)
  })

  it('positions values proportionally and clamps to the ends', () => {
    expect(scalePosition(0.25, 0.5)).toBe(50)
    expect(scalePosition(0.1, 0.5)).toBe(20)
    expect(scalePosition(-0.1, 0.5)).toBe(0)
    expect(scalePosition(0.9, 0.5)).toBe(100)
  })

  it('places the patient marker at the right position and labels the references', () => {
    render(<RiskScale probability={0.4} threshold={0.115} highMin={0.197} baseRate={0.114} tier="high" />)
    expect(screen.getByTestId('patient-marker')).toHaveStyle({ left: '80%' })
    expect(screen.getByText('40.0%')).toBeInTheDocument()
    expect(screen.getByText(/Threshold/)).toBeInTheDocument()
    expect(screen.getByText(/Average/)).toBeInTheDocument()
  })
})

describe('narrative', () => {
  it('leads with the probability and a multiple of the average', () => {
    expect(riskNarrative(0.47, 0.114)).toBe('47% estimated chance of readmission within 30 days, about 4× the average patient in this population.')
    expect(riskNarrative(0.16, 0.114)).toBe('16% estimated chance of readmission within 30 days, about 1.4× the average patient in this population.')
  })

  it('describes below-average and average patients plainly', () => {
    expect(riskNarrative(0.05, 0.114)).toMatch(/below the 11% average/)
    expect(riskNarrative(0.115, 0.114)).toMatch(/close to the 11% average/)
  })

  it('phrases percentiles in both directions', () => {
    expect(percentileSentence(99.9)).toBe('Higher than 99% of patients in the test set')
    expect(percentileSentence(81)).toBe('Higher than 81% of patients in the test set')
    expect(percentileSentence(20)).toBe('Lower than 80% of patients in the test set')
    expect(percentileSentence(null)).toBeNull()
  })
})

describe('waterfall', () => {
  const drivers = [
    { feature: 'number_inpatient', contribution: 1.2 },
    { feature: 'number_diagnoses', contribution: -0.2 },
  ]

  it('walks from the base rate to the patient probability exactly (log-odds)', () => {
    const steps = buildWaterfall(0.114, 0.47, drivers, 'log-odds', (f) => f)
    expect(steps[0]).toMatchObject({ kind: 'base', end: 0.114 })
    expect(steps.at(-1)).toMatchObject({ kind: 'total', end: 0.47 })
    const moved = steps.filter((s) => s.kind === 'driver' || s.kind === 'other').reduce((a, s) => a + s.delta, 0)
    expect(0.114 + moved).toBeCloseTo(0.47, 10)
    expect(steps[1].delta).toBeGreaterThan(0)
    expect(steps[2].delta).toBeLessThan(0)
  })

  it('adds probability-scale contributions directly', () => {
    const steps = buildWaterfall(0.1, 0.18, [{ feature: 'a', contribution: 0.05 }], 'probability', (f) => f)
    expect(steps[1].end).toBeCloseTo(0.15)
    expect(steps.find((s) => s.kind === 'other')?.delta).toBeCloseTo(0.03)
  })
})

describe('plain-language driver labels', () => {
  it('turns counts into sentences with correct plurals', () => {
    expect(describeDriver({ feature: 'number_inpatient', value: '16', label: '' })).toBe('16 inpatient admissions in the past year')
    expect(describeDriver({ feature: 'number_emergency', value: '1', label: '' })).toBe('1 emergency visit in the past year')
    expect(describeDriver({ feature: 'time_in_hospital', value: '9', label: '' })).toBe('Stayed 9 days')
  })

  it('cleans up coded categories', () => {
    expect(describeDriver({ feature: 'discharge_disposition_id', value: 'Discharged/transferred to SNF (3)', label: '' })).toBe('Discharged to SNF')
    expect(describeDriver({ feature: 'discharge_disposition_id', value: 'Discharged to home (1)', label: '' })).toBe('Discharged home')
    expect(describeDriver({ feature: 'A1Cresult', value: 'Not measured', label: '' })).toBe('HbA1c not measured')
    expect(describeDriver({ feature: 'insulin', value: 'Down', label: 'Insulin' })).toBe('Insulin: dose decreased')
  })
})
