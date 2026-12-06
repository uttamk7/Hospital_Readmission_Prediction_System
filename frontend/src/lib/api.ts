import { create, isAxiosError, type AxiosError } from 'axios'

const TOKEN_KEY = 'readmit.token'
export const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'

let memoryToken: string | null = null

export const tokenStore = {
  get(): string | null {
    if (memoryToken) return memoryToken
    try {
      memoryToken = sessionStorage.getItem(TOKEN_KEY)
    } catch {
      memoryToken = null
    }
    return memoryToken
  },
  set(token: string) {
    memoryToken = token
    try {
      sessionStorage.setItem(TOKEN_KEY, token)
    } catch {
      /* storage unavailable: keep in memory only */
    }
  },
  clear() {
    memoryToken = null
    try {
      sessionStorage.removeItem(TOKEN_KEY)
    } catch {
      /* ignore */
    }
  },
}

export const UNAUTHORIZED_EVENT = 'readmit:unauthorized'

export const api = create({ baseURL: API_BASE, timeout: 30_000 })

api.interceptors.request.use((config) => {
  const token = tokenStore.get()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (r) => r,
  (error: AxiosError) => {
    const url = error.config?.url ?? ''
    if (error.response?.status === 401 && !url.includes('/auth/login')) {
      tokenStore.clear()
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
    }
    return Promise.reject(error)
  },
)

export interface ValidationIssue {
  loc: (string | number)[]
  msg: string
}

/** Extract a human-readable message from any API error. */
export function apiErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (isAxiosError(error)) {
    if (!error.response) return 'Cannot reach the server. Check that the API is running.'
    const detail = (error.response.data as { detail?: unknown } | undefined)?.detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail) && detail.length) {
      const first = detail[0] as ValidationIssue
      const field = (first.loc ?? []).filter((p) => p !== 'body').join('.')
      return field ? `${field}: ${first.msg}` : first.msg
    }
    return `${error.response.status} ${error.response.statusText || fallback}`
  }
  if (error instanceof Error) return error.message
  return fallback
}

export function validationIssues(error: unknown): ValidationIssue[] {
  if (isAxiosError(error) && error.response?.status === 422) {
    const detail = (error.response.data as { detail?: unknown } | undefined)?.detail
    if (Array.isArray(detail)) return detail as ValidationIssue[]
  }
  return []
}

/** Fetch a protected binary resource (PNG/CSV) with the auth header. */
export async function fetchBlob(path: string): Promise<Blob> {
  const res = await api.get(path, { responseType: 'blob' })
  return res.data as Blob
}
