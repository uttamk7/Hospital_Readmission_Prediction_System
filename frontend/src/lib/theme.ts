import { useCallback, useEffect, useState } from 'react'

export type ThemeChoice = 'system' | 'light' | 'dark'
const KEY = 'thirty.theme'
const media = () => (typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined)

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch {
    /* storage unavailable */
  }
  return 'system'
}

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && !!media()?.matches)
  document.documentElement.classList.toggle('dark', dark)
}

/** Theme preference: follows the OS by default; light/dark can be pinned and is remembered. */
export function useTheme() {
  const [choice, setChoiceState] = useState<ThemeChoice>(readChoice)
  const [resolved, setResolved] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )

  useEffect(() => {
    const mq = media()
    const sync = () => {
      apply(choice)
      setResolved(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
    }
    sync()
    mq?.addEventListener('change', sync)
    return () => mq?.removeEventListener('change', sync)
  }, [choice])

  const setChoice = useCallback((c: ThemeChoice) => {
    try {
      localStorage.setItem(KEY, c)
    } catch {
      /* ignore */
    }
    setChoiceState(c)
  }, [])

  const toggle = useCallback(() => setChoice(resolved === 'dark' ? 'light' : 'dark'), [resolved, setChoice])
  return { choice, resolved, setChoice, toggle }
}
