// "Open as company" state. The tenant token itself lives where a normal company
// login puts it (lib/api setToken); this only remembers, for this browser tab,
// that the session was opened by a platform admin and which company to return to.
// sessionStorage is read synchronously so the banner can reserve its height on
// first paint.

const KEY = 'dl_impersonating'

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

export function setImpersonation(v: Impersonation | null) {
  try {
    if (v) sessionStorage.setItem(KEY, JSON.stringify(v))
    else sessionStorage.removeItem(KEY)
  } catch {
    /* storage unavailable */
  }
}

/** Where "Return to admin" (or an expired impersonation token) sends the admin. */
export function adminReturnPath(v: Impersonation): string {
  return `/admin/companies/${encodeURIComponent(v.companyId)}`
}
