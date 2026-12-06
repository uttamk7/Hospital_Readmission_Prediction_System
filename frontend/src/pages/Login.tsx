import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { z } from 'zod'
import { Logo, LogoMark } from '@/components/brand/Logo'
import { Button } from '@/components/ui/Button'
import { Field, Input } from '@/components/ui/Field'
import { apiErrorMessage } from '@/lib/api'
import { useAuth } from '@/lib/authContext'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

const schema = z.object({
  email: z.string().trim().min(1, 'Enter your email address').email('That doesn’t look like an email address'),
  password: z.string().min(1, 'Enter your password'),
})
type FormValues = z.infer<typeof schema>

const DEMO = [
  { role: 'Clinician', email: 'clinician@readmit.demo', password: 'Demo@12345', note: 'Assess and batch-score' },
  { role: 'Analyst', email: 'analyst@readmit.demo', password: 'Demo@12345', note: 'Read-only' },
  { role: 'Admin', email: 'admin@readmit.demo', password: 'Admin@12345', note: 'Users and models' },
]

const FACTS = [
  { value: '99,340', text: 'inpatient encounters from 130 US hospitals used for training and evaluation' },
  { value: '19,773', text: 'encounters in a patient-disjoint test set, never seen during tuning' },
  { value: '3', text: 'models compared — logistic regression, random forest and gradient boosting — with calibrated probabilities' },
]

export default function LoginPage() {
  const { user, login } = useAuth()
  useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const [submitting, setSubmitting] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const from = (location.state as { from?: string } | null)?.from ?? '/'

  const { register, handleSubmit, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })

  useEffect(() => {
    document.title = 'Sign in · Thirty'
  }, [])

  if (user) return <Navigate to={from} replace />

  const onSubmit = async (v: FormValues) => {
    setSubmitting(true)
    try {
      await login(v.email, v.password)
      navigate(from, { replace: true })
    } catch (e) {
      toast.error(apiErrorMessage(e, 'Sign-in failed'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <section className="flex flex-col justify-between border-line px-6 py-8 sm:px-10 lg:border-r lg:px-14 lg:py-14">
        <div className="lg:hidden"><Logo size={26} descriptor /></div>
        <div className="hidden items-center gap-4 lg:flex">
          <LogoMark size={64} className="text-fg" />
          <div>
            <p className="serif text-[30px] leading-none font-medium tracking-[-0.015em] text-fg">Thirty</p>
            <p className="mt-1.5 text-sm text-muted">Readmission risk, explained</p>
          </div>
        </div>
        <div className="my-12 max-w-[34rem] lg:my-0">
          <h1 className="serif text-xl leading-tight font-normal text-fg sm:text-2xl lg:text-[44px] lg:leading-[1.08] lg:tracking-[-0.02em]">
            Know which patients are likely to return within thirty days — and why — before they go home.
          </h1>
          <dl className="mt-10 hidden gap-5 lg:grid">
            {FACTS.map((f) => (
              <div key={f.value} className="grid grid-cols-[88px_1fr] items-baseline gap-4 border-t border-line pt-4">
                <dt className="num text-lg text-fg">{f.value}</dt>
                <dd className="text-base leading-relaxed text-fg-2">{f.text}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p className="hidden max-w-[34rem] text-xs leading-relaxed text-muted lg:block">
          Research prototype for an academic capstone, trained on the UCI Diabetes 130-US Hospitals dataset (1999–2008). Not a medical device and not for clinical decision-making.
        </p>
      </section>

      <section className="flex items-start justify-center px-6 pb-12 sm:px-10 lg:items-center lg:bg-surface lg:py-12">
        <div className="w-full max-w-[360px]">
          <h2 className="text-lg font-semibold">Sign in</h2>
          <p className="mt-1 text-base text-muted">Use your work account, or pick a demo role below.</p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4" noValidate>
            <Field label="Email" htmlFor="email" error={errors.email?.message} required>
              <Input id="email" type="email" autoComplete="username" aria-invalid={!!errors.email} {...register('email')} />
            </Field>
            <Field label="Password" htmlFor="password" error={errors.password?.message} required>
              <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...register('password')} />
            </Field>
            <Button type="submit" size="lg" className="w-full" loading={submitting}>
              Sign in <ArrowRight strokeWidth={1.5} />
            </Button>
          </form>

          <div className="mt-10">
            <p className="mb-2 text-sm text-muted">Demo accounts</p>
            <div className="flex flex-wrap gap-2">
              {DEMO.map((d) => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => {
                    setPicked(d.email)
                    setValue('email', d.email, { shouldValidate: true })
                    setValue('password', d.password, { shouldValidate: true })
                  }}
                  title={`${d.email} · ${d.note}`}
                  className={cn(
                    'h-8 rounded-md border px-3 text-sm transition-colors duration-150',
                    picked === d.email ? 'border-fg text-fg' : 'border-line-strong text-fg-2 hover:border-faint hover:text-fg',
                  )}
                >
                  {d.role}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Fills in the form; press Sign in to continue.</p>
          </div>
          <p className="mt-12 text-xs leading-relaxed text-muted lg:hidden">
            Research prototype for an academic capstone. Not a medical device and not for clinical decision-making.
          </p>
        </div>
      </section>
    </div>
  )
}
