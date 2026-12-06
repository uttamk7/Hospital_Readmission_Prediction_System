import { ChevronDown } from 'lucide-react'
import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export const controlClass =
  'w-full rounded-md border border-line-strong bg-surface px-3 text-base text-fg placeholder:text-faint transition-colors duration-150 ' +
  'hover:border-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 ' +
  'disabled:bg-sunken disabled:opacity-70 aria-[invalid=true]:border-high aria-[invalid=true]:ring-high/15'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Unit shown inside the field on the right, e.g. "days". */
  unit?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, unit, ...props }, ref) {
  if (!unit) return <input ref={ref} className={cn(controlClass, 'h-9', className)} {...props} />
  return (
    <div className="relative">
      <input ref={ref} className={cn(controlClass, 'h-9 pr-16', className)} {...props} />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted">{unit}</span>
    </div>
  )
})

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...props },
  ref,
) {
  return (
    <div className="relative min-w-0">
      <select ref={ref} className={cn(controlClass, 'h-9 appearance-none truncate pr-8', className)} {...props}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted" strokeWidth={1.5} aria-hidden />
    </div>
  )
})

interface FieldProps {
  label: ReactNode
  htmlFor?: string
  error?: string
  help?: ReactNode
  required?: boolean
  children: ReactNode
  className?: string
}

export function Field({ label, htmlFor, error, help, required, children, className }: FieldProps) {
  const describedBy = htmlFor ? `${htmlFor}-desc` : undefined
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-fg">
        {label}
        {!required && <span className="ml-1.5 font-normal text-faint">optional</span>}
      </label>
      {children}
      {(error || help) && (
        <p id={describedBy} className={cn('text-xs leading-snug', error ? 'text-high-ink' : 'text-muted')} role={error ? 'alert' : undefined}>
          {error || help}
        </p>
      )}
    </div>
  )
}
