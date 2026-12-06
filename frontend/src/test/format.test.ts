import { ageLabel, ci, fieldFromLoc, pct, pValue, tierFor } from '@/lib/format'

describe('format helpers', () => {
  it('formats probabilities as whole percents by default', () => {
    expect(pct(0.3127)).toBe('31%')
    expect(pct(0.1139, 1)).toBe('11.4%')
    expect(pct(null)).toBe('—')
    expect(pct(Number.NaN)).toBe('—')
  })

  it('assigns risk tiers from threshold and high cut-off', () => {
    expect(tierFor(0.05, 0.12, 0.19)).toBe('low')
    expect(tierFor(0.12, 0.12, 0.19)).toBe('medium')
    expect(tierFor(0.25, 0.12, 0.19)).toBe('high')
  })

  it('extracts the field name from a FastAPI 422 loc', () => {
    expect(fieldFromLoc(['body', 'time_in_hospital'])).toBe('time_in_hospital')
    expect(fieldFromLoc(['body'])).toBeNull()
  })

  it('formats confidence intervals, p-values and age brackets', () => {
    expect(ci([0.61234, 0.65678])).toBe('[0.612, 0.657]')
    expect(ci(undefined)).toBe('')
    expect(pValue(0.0001)).toBe('< 0.001')
    expect(pValue(0.178)).toBe('0.178')
    expect(ageLabel('[70-80)')).toBe('70–80')
  })
})

import { niceTicks } from '@/lib/chart'

describe('niceTicks', () => {
  it('produces round, evenly spaced axis ticks covering the max', () => {
    expect(niceTicks(0.38)).toEqual([0, 0.1, 0.2, 0.3, 0.4])
    expect(niceTicks(0.19)).toEqual([0, 0.05, 0.1, 0.15, 0.2])
    expect(niceTicks(0)).toEqual([0, 1])
  })
})
