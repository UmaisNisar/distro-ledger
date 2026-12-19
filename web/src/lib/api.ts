import axios from 'axios'
import { toast } from 'sonner'
import { adminReturnPath, getImpersonation, setImpersonation } from './impersonation'

const TOKEN_KEY = 'dl_token'

// In prod, set VITE_API_URL to the deployed API origin. In dev, '' uses the Vite proxy.
const baseURL = import.meta.env.VITE_API_URL ?? ''

export const api = axios.create({ baseURL })

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* storage unavailable (private mode) — token stays in memory only */
  }
}

// ---- Global in-flight tracker (drives the cold-start "waking server" indicator) ----
// Counts every API request across the app — including login, which doesn't go
// through React Query — so the indicator can appear whenever the API is slow.
let inflight = 0
const inflightListeners = new Set<(n: number) => void>()
function setInflight(n: number) {
  inflight = n
  inflightListeners.forEach((fn) => fn(inflight))
}
export function getInflight(): number {
  return inflight
}
export function subscribeInflight(fn: (n: number) => void): () => void {
  inflightListeners.add(fn)
  return () => inflightListeners.delete(fn)
}

api.interceptors.request.use(
  (config) => {
    setInflight(inflight + 1)
    const token = getToken()
    if (token) config.headers.Authorization = `Bearer ${token}`
    return config
  },
  (error) => {
    setInflight(Math.max(0, inflight - 1))
    return Promise.reject(error)
  },
)

/** Leave an admin "open as company" session: drop the tenant token and the flag,
 * then full-navigate back to that company in the admin panel. */
export function endImpersonation() {
  const imp = getImpersonation()
  setToken(null)
  setImpersonation(null)
  location.href = imp ? adminReturnPath(imp) : '/admin'
}

// Company login shows its own error (including the suspended message), so the
// global 403 toast skips it.
const isLoginCall = (url?: string) => !!url && url.includes('/api/auth/login')

// On 401, drop the token and bounce to login (or back to the admin panel when an
// impersonation token expired). On 403 (suspended company) show the server's
// message once instead of letting each screen fail silently.
api.interceptors.response.use(
  (r) => {
    setInflight(Math.max(0, inflight - 1))
    return r
  },
  (error) => {
    setInflight(Math.max(0, inflight - 1))
    const status = error?.response?.status
    if (status === 401 && getToken()) {
      if (getImpersonation()) {
        endImpersonation()
      } else {
        setToken(null)
        if (!location.pathname.startsWith('/login')) location.href = '/login'
      }
    } else if (status === 403 && !isLoginCall(error?.config?.url)) {
      toast.error(apiErrorMessage(error, 'You do not have access to this.'), { id: 'api-403' })
    }
    return Promise.reject(error)
  },
)

type ErrorBody = { message?: string; detail?: string; title?: string; errors?: Record<string, string[]> }

export function apiErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as ErrorBody | undefined
    const firstFieldError = data?.errors ? Object.values(data.errors).flat()[0] : undefined
    return data?.message ?? firstFieldError ?? data?.detail ?? data?.title ?? error.message ?? fallback
  }
  return fallback
}

/** HTTP status of a failed API call, if any. */
export function apiStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined
}

/** Field errors from a 400 ValidationProblem, keyed by camelCase field name. */
export function apiFieldErrors(error: unknown): Record<string, string> {
  if (!axios.isAxiosError(error)) return {}
  const errors = (error.response?.data as ErrorBody | undefined)?.errors
  if (!errors) return {}
  const out: Record<string, string> = {}
  for (const [key, msgs] of Object.entries(errors)) {
    if (!msgs?.length) continue
    out[key.charAt(0).toLowerCase() + key.slice(1)] = msgs[0]
  }
  return out
}
