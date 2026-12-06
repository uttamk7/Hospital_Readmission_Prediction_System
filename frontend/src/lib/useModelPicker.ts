import { useMemo, useState } from 'react'
import { useModels } from './queries'
import { MODEL_ORDER } from './format'
import type { ModelVersion } from './types'

/** One selectable version per algorithm (the active one, else the newest), defaulting to the active model. */
export function useModelPicker() {
  const models = useModels()
  const [picked, setId] = useState<number | null>(null)
  const options = useMemo(() => {
    const best = new Map<string, ModelVersion>()
    for (const m of models.data ?? []) {
      const cur = best.get(m.name)
      if (!cur || (m.is_active && !cur.is_active) || (!cur.is_active && m.id > cur.id)) best.set(m.name, m)
    }
    return [...best.values()].sort((a, b) => MODEL_ORDER.indexOf(a.name) - MODEL_ORDER.indexOf(b.name))
  }, [models.data])
  const fallback = models.data?.find((m) => m.is_active) ?? models.data?.[0]
  const id = picked ?? fallback?.id ?? null
  const selected = models.data?.find((m) => m.id === id)
  return { models, id, setId, options, selected }
}
