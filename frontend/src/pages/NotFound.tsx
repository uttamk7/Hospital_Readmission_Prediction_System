import { Link } from 'react-router-dom'
import { EmptyDial } from '@/components/brand/Logo'
import { Button } from '@/components/ui/Button'

export default function NotFound() {
  return (
    <div className="grid min-h-[56vh] place-items-center text-center">
      <div>
        <EmptyDial size={64} className="mx-auto" />
        <h1 className="serif mt-6 text-xl">This page doesn’t exist</h1>
        <p className="mt-2 text-base text-muted">The address may be mistyped, or the page has moved.</p>
        <Link to="/" className="mt-6 inline-block"><Button variant="secondary">Back to overview</Button></Link>
      </div>
    </div>
  )
}
