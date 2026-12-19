import axios from 'axios'
import { toast } from 'sonner'
import { adminReturnPath, getImpersonation, getImpersonationToken, setImpersonation } from './impersonation'

const TOKEN_KEY = 'dl_token'

// In prod, set VITE_API_URL to the deployed API origin. In dev, '' uses the Vite proxy.
const baseURL = import.meta.env.VITE_API_URL ?? ''

export const api = axios.create({ baseURL })

/** The token for this tab: an admin's "open as company" token (per tab) wins over the
 * company's own sign-in (shared by every tab). */
export function getToken(): string | null {
  const impersonating = getImpersonationToken()
  if (impersonating) return impersonating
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

/** Sign this tab out. While impersonating, only the tab's own impersonation token goes;
 * a real company session in localStorage is left alone. */
export function clearSessionToken() {
  // No per-tab token means the localStorage token is this tab's session: either a normal
  // sign-in, or an impersonation started by an older call site that still put it there.
  if (!getImpersonationToken()) setToken(null)
  setImpersonation(null)
}

/** Leave an admin "open as company" session: drop this tab's tenant token and the flag,
 * then full-navigate back to that company in the admin panel. */
export function endImpersonation() {
  const imp = getImpersonation()
  clearSessionToken()
  location.href = imp ? adminReturnPath(imp) : '/admin'
}

// ---- One-shot notice carried across the full-page redirect to /login ----
const NOTICE_KEY = 'dl_notice'

/** Read and forget the notice left by a forced sign-out (e.g. company suspended). */
export function takeSessionNotice(): string | null {
  try {
    const msg = sessionStorage.getItem(NOTICE_KEY)
    if (msg) sessionStorage.removeItem(NOTICE_KEY)
    return msg
  } catch {
    return null
  }
}

let signingOut = false
/** Drop the session and full-navigate to sign-in, where `notice` explains why (an admin's
 * impersonated session goes back to the admin panel instead, which shows the company's
 * status). The reload also empties the in-memory query cache, so nothing from the old
 * session stays on screen. */
function forceSignOut(notice?: string) {
  if (signingOut) return
  signingOut = true
  const imp = getImpersonation()
  clearSessionToken()
  if (notice && !imp) {
    try {
      sessionStorage.setItem(NOTICE_KEY, notice)
    } catch {
      /* storage unavailable: the redirect still happens */
    }
  }
  location.href = imp ? adminReturnPath(imp) : '/login'
}

// Company login shows its own error (including the suspended message), so the
// global 403 toast skips it.
const isLoginCall = (url?: string) => !!url && url.includes('/api/auth/login')

/** True when the failed call carried this tab's current token. Ending the session only
 * then means a late failure from an old session (e.g. an impersonated call still in flight
 * after "Return to admin") can't sign out the real company session that replaced it. */
function sentWithCurrentToken(error: unknown): boolean {
  const token = getToken()
  return !!token && axios.isAxiosError(error) && error.config?.headers?.Authorization === `Bearer ${token}`
}

// A company 403 carrying the suspension message means the session is over.
const isSuspended = (error: unknown) => /suspended/i.test(serverMessage(error) ?? '')

// On 401, drop the token and bounce to login (or back to the admin panel when an
// impersonation token expired). A 403 because the company was suspended ends the
// session the same way and explains why on the sign-in page. Any other 403 shows
// the server's message once instead of letting each screen fail silently.
api.interceptors.response.use(
  (r) => {
    setInflight(Math.max(0, inflight - 1))
    return r
  },
  (error) => {
    setInflight(Math.max(0, inflight - 1))
    const status = error?.response?.status
    if (status === 401 && sentWithCurrentToken(error)) {
      if (getImpersonation()) {
        endImpersonation()
      } else {
        setToken(null)
        if (!location.pathname.startsWith('/login')) location.href = '/login'
      }
    } else if (status === 403 && !isLoginCall(error?.config?.url) && sentWithCurrentToken(error) && isSuspended(error)) {
      forceSignOut(serverMessage(error))
    } else if (status === 403 && !isLoginCall(error?.config?.url) && !signingOut) {
      toast.error(apiErrorMessage(error, 'You do not have access to this.'), { id: 'api-403' })
    }
    return Promise.reject(error)
  },
)

type ErrorBody = { message?: string; detail?: string; title?: string; errors?: Record<string, string[]> }

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined)

/** A human message written by the server, if the response carried one. Framework
 * titles ("Unauthorized", "One or more validation errors occurred.") don't count. */
function serverMessage(error: unknown): string | undefined {
  if (!axios.isAxiosError(error)) return undefined
  const data = error.response?.data as ErrorBody | string | undefined
  if (!data || typeof data !== 'object') return undefined
  const firstFieldError = data.errors ? Object.values(data.errors).flat()[0] : undefined
  return text(data.message) ?? text(firstFieldError) ?? text(data.detail)
}

/** What to tell the user about a failed call: the server's own message, else the
 * caller's fallback. Never axios' "Request failed with status code …" text. */
export function apiErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  const msg = serverMessage(error)
  if (msg) return msg
  if (axios.isAxiosError(error) && !error.response && error.code !== 'ERR_CANCELED')
    return 'Could not reach the server. Check your connection and try again.'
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
