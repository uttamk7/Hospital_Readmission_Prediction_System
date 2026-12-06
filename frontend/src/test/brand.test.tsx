import { render, screen } from '@testing-library/react'
import { EmptyDial, Logo, LogoMark } from '@/components/brand/Logo'
import { ARC_DAYS, DAYS, ticks } from '@/components/brand/geometry'

describe('Thirty logo', () => {
  it('draws one tick per day except the return day, which is the dot', () => {
    const t = ticks()
    expect(t).toHaveLength(DAYS - 1)
    expect(t.filter((x) => x.emphasis)).toHaveLength(ARC_DAYS)
  })

  it('renders the full dial at sidebar size with an accessible name', () => {
    const { container } = render(<LogoMark size={24} />)
    expect(screen.getByRole('img', { name: 'Thirty' })).toBeInTheDocument()
    expect(container.querySelectorAll('line')).toHaveLength(DAYS - 1)
    expect(container.querySelectorAll('circle')).toHaveLength(1)
  })

  it('simplifies to a ring and dot at favicon size', () => {
    const { container } = render(<LogoMark size={16} />)
    expect(container.querySelectorAll('line')).toHaveLength(0)
    expect(container.querySelector('path')).not.toBeNull()
    expect(container.querySelectorAll('circle')).toHaveLength(1)
  })

  it('is single-colour when mono', () => {
    const { container } = render(<LogoMark size={64} mono />)
    const strokes = new Set([...container.querySelectorAll('line')].map((l) => l.getAttribute('stroke')))
    expect([...strokes]).toEqual(['currentColor'])
  })

  it('renders the wordmark and descriptor', () => {
    render(<Logo descriptor />)
    expect(screen.getByText('Thirty')).toBeInTheDocument()
    expect(screen.getByText('Readmission risk, explained')).toBeInTheDocument()
  })

  it('renders the empty-state dial without an accessible name', () => {
    const { container } = render(<EmptyDial />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden')
  })
})
