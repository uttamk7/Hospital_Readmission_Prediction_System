import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import type {
  About, AuditEntry, BatchJob, Comparison, Curves, Eda, Encounter, ExampleCase, Fairness, FieldSpec, GlobalExplain,
  Health, Icd9Option, ModelVersion, Page, PatientDetail, PatientListItem, Prediction, PredictionDetail,
  PredictionListItem, Summary, SystemInfo, ThresholdRow, User, WhatIfOut,
} from './types'

const get = async <T,>(url: string, params?: Record<string, unknown>) => (await api.get<T>(url, { params })).data
const STATIC = { staleTime: Infinity, gcTime: Infinity }

export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: () => get<Health>('/health'), refetchInterval: 60_000 })
export const useSchema = () => useQuery({ queryKey: ['meta', 'schema'], queryFn: () => get<FieldSpec[]>('/meta/schema'), ...STATIC })
export const useLookups = () =>
  useQuery({ queryKey: ['meta', 'lookups'], queryFn: () => get<Record<string, Record<string, string>>>('/meta/lookups'), ...STATIC })
export const useExamples = () => useQuery({ queryKey: ['meta', 'examples'], queryFn: () => get<ExampleCase[]>('/meta/examples'), ...STATIC })
export const useAbout = () => useQuery({ queryKey: ['meta', 'about'], queryFn: () => get<About>('/meta/about'), staleTime: 300_000 })
export const useIcd9 = (q: string) =>
  useQuery({
    queryKey: ['meta', 'icd9', q],
    queryFn: () => get<Icd9Option[]>('/meta/icd9', { q, limit: 12 }),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  })

export const useSummary = (days: number) =>
  useQuery({ queryKey: ['analytics', 'summary', days], queryFn: () => get<Summary>('/analytics/summary', { days }), staleTime: 30_000 })
export const useEda = () => useQuery({ queryKey: ['analytics', 'eda'], queryFn: () => get<Eda>('/analytics/eda'), ...STATIC })
export const useSharedFigures = () =>
  useQuery({ queryKey: ['analytics', 'figures'], queryFn: () => get<string[]>('/analytics/figures'), staleTime: 300_000 })
export const useFairness = (id: number | undefined) =>
  useQuery({ queryKey: ['fairness', id], queryFn: () => get<Fairness>(`/analytics/fairness/${id}`), enabled: !!id, ...STATIC })

export const useModels = () => useQuery({ queryKey: ['models'], queryFn: () => get<ModelVersion[]>('/models'), staleTime: 60_000 })
export const useComparison = () =>
  useQuery({ queryKey: ['models', 'compare'], queryFn: () => get<Comparison>('/models/compare'), staleTime: 60_000 })
export const useCurves = (id: number | null | undefined) =>
  useQuery({ queryKey: ['models', id, 'curves'], queryFn: () => get<Curves>(`/models/${id}/curves`), enabled: !!id, ...STATIC })
export const useThresholds = (id: number | null | undefined) =>
  useQuery({ queryKey: ['models', id, 'thresholds'], queryFn: () => get<ThresholdRow[]>(`/models/${id}/thresholds`), enabled: !!id, ...STATIC })
export const useModelCard = (id: number | null | undefined) =>
  useQuery({ queryKey: ['models', id, 'card'], queryFn: () => get<Record<string, unknown>>(`/models/${id}/card`), enabled: !!id, ...STATIC })
export const useGlobalExplain = (id: number | null | undefined) =>
  useQuery({ queryKey: ['explain', id], queryFn: () => get<GlobalExplain>(`/explain/global/${id}`), enabled: !!id, ...STATIC })

export function useActivateModel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: number) => (await api.post(`/models/${id}/activate`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['models'] })
      qc.invalidateQueries({ queryKey: ['analytics'] })
      qc.invalidateQueries({ queryKey: ['health'] })
      qc.invalidateQueries({ queryKey: ['meta', 'about'] })
    },
  })
}

export function usePredict() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: Encounter) => (await api.post<Prediction>('/predict', body)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['predictions'] })
      qc.invalidateQueries({ queryKey: ['patients'] })
      qc.invalidateQueries({ queryKey: ['analytics', 'summary'] })
    },
  })
}

export const useWhatIf = () =>
  useMutation({
    mutationFn: async (body: { base: Encounter; changes: Encounter }) => (await api.post<WhatIfOut>('/predict/what-if', body)).data,
  })

export interface PredictionFilters {
  page: number
  size: number
  tier?: string
  source?: string
  q?: string
  model_id?: number
  sort?: string
}
export const usePredictions = (f: PredictionFilters) =>
  useQuery({
    queryKey: ['predictions', f],
    queryFn: () => get<Page<PredictionListItem>>('/predictions', { ...f }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })
export const usePredictionDetail = (id: number | null) =>
  useQuery({ queryKey: ['predictions', 'detail', id], queryFn: () => get<PredictionDetail>(`/predictions/${id}`), enabled: !!id })

export const usePatients = (f: { page: number; size: number; q?: string; tier?: string }) =>
  useQuery({
    queryKey: ['patients', f],
    queryFn: () => get<Page<PatientListItem>>('/patients', { ...f }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })
export const usePatient = (ref: string | undefined) =>
  useQuery({ queryKey: ['patients', 'detail', ref], queryFn: () => get<PatientDetail>(`/patients/${encodeURIComponent(ref!)}`), enabled: !!ref })

export const useBatchJobs = () => useQuery({ queryKey: ['batch'], queryFn: () => get<BatchJob[]>('/predict/batch', { limit: 10 }) })
export const useBatchJob = (id: string | null) =>
  useQuery({
    queryKey: ['batch', id],
    queryFn: () => get<BatchJob>(`/predict/batch/${id}`),
    enabled: !!id,
    refetchInterval: (q) => {
      const s = q.state.data?.status
      return s === 'done' || s === 'failed' ? false : 1200
    },
  })
export const useBatchResults = (id: string | null, enabled: boolean, page: number, tier?: string) =>
  useQuery({
    queryKey: ['batch', id, 'results', page, tier],
    queryFn: () => get<Page<PredictionListItem>>(`/predict/batch/${id}/results`, { page, size: 25, tier }),
    enabled: !!id && enabled,
    placeholderData: keepPreviousData,
  })

export const useUsers = () => useQuery({ queryKey: ['admin', 'users'], queryFn: () => get<User[]>('/admin/users') })
export const useAudit = (page: number, action?: string) =>
  useQuery({
    queryKey: ['admin', 'audit', page, action],
    queryFn: () => get<Page<AuditEntry>>('/admin/audit', { page, size: 25, action: action || undefined }),
    placeholderData: keepPreviousData,
  })
export const useSystem = () => useQuery({ queryKey: ['admin', 'system'], queryFn: () => get<SystemInfo>('/admin/system') })

export const useExperiments = () =>
  useQuery({
    queryKey: ['analytics', 'experiments'],
    queryFn: () => get<import('./types').Experiments>('/analytics/experiments'),
    staleTime: 300_000,
    retry: false,
  })
