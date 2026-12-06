import { render, screen } from '@testing-library/react'
import { RiskBadge } from '@/components/risk/RiskBadge'

describe('RiskBadge', () => {
  it('shows a text label, never colour alone', () => {
    render(<RiskBadge tier="high" />)
    expect(screen.getByText('High risk')).toBeInTheDocument()
  })

  it('renders the short label and an icon', () => {
    const { container } = render(<RiskBadge tier="medium" short />)
    expect(screen.getByText('Medium')).toBeInTheDocument()
    expect(container.querySelector('svg')).not.toBeNull()
  })

  it('describes the tier on hover', () => {
    render(<RiskBadge tier="low" />)
    expect(screen.getByTitle('Below the operating threshold')).toBeInTheDocument()
  })
})
