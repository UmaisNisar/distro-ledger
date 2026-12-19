// "Open as company" state, kept per browser tab in sessionStorage: which company
// the admin opened (for the banner and "Return to admin") and the short-lived
// tenant token itself. Keeping the token here, not in localStorage, stops it
// leaking into other tabs and leaves any real company session in localStorage
// untouched. sessionStorage is read synchronously so the banner can reserve its
// height on first paint.

const KEY = 'dl_impersonating'
const TOKEN_KEY = 'dl_impersonation_token'

export interface Impersonation {
  companyId: string
  companyName: string
}

export function getImpersonation(): Impersonation | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<Impersonation>
    return typeof v.companyId === 'string' && typeof v.companyName === 'string'
      ? { companyId: v.companyId, companyName: v.companyName }
      : null
  } catch {
    return null
  }
}

/** The impersonation token for this tab, if an admin opened a company here. */
export function getImpersonationToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

/** Start an "open as company" session in this tab only. */
export function startImpersonation(token: string, v: Impersonation) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token)
    sessionStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    /* storage unavailable */
  }
}

/** Set or clear the banner flag. Clearing also drops this tab's impersonation token. */
export function setImpersonation(v: Impersonation | null) {
  try {
    if (v) {
      sessionStorage.setItem(KEY, JSON.stringify(v))
    } else {
      sessionStorage.removeItem(KEY)
      sessionStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    /* storage unavailable */
  }
}

/** Where "Return to admin" (or an expired impersonation token) sends the admin. */
export function adminReturnPath(v: Impersonation): string {
  return `/admin/companies/${encodeURIComponent(v.companyId)}`
}
