import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api, clearSessionToken, getToken, setToken, takeSessionNotice } from '../lib/api'
import { setImpersonation } from '../lib/impersonation'
import type { AuthResponse, Company } from '../lib/types'
import { applyAccent } from '../theme/theme'
import { setNumberingSystem } from '../lib/format'

interface AuthState {
  company: Company | null
  ready: boolean
  onboard: (payload: unknown) => Promise<void>
  login: (slug: string, password: string) => Promise<void>
  logout: () => void
  setCompany: (c: Company) => void
}

const AuthContext = createContext<AuthState | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [company, setCompanyState] = useState<Company | null>(null)
  const [ready, setReady] = useState(false)
  const queryClient = useQueryClient()
  // Cached queries are keyed by URL, not by company, so a session change must drop them all:
  // otherwise the next company in the same tab sees the previous company's data.
  const resetCache = useCallback(() => queryClient.clear(), [queryClient])

  const setCompany = useCallback((c: Company) => {
    setCompanyState(c)
    applyAccent(c.themeColor)
    setNumberingSystem(c.currencyCode)
  }, [])

  // On boot, if we have a token, hydrate the company.
  useEffect(() => {
    let active = true
    async function boot() {
      // A forced sign-out (company suspended) left a reason to show on the sign-in page.
      // Sonner replays toasts raised before the Toaster mounts.
      const notice = takeSessionNotice()
      if (notice) toast.error(notice, { id: 'session-notice', duration: Infinity })
      // No token: nothing to hydrate, and asking anyway only produces a 401.
      if (!getToken()) {
        if (active) setReady(true)
        return
      }
      try {
        const { data } = await api.get<Company>('/api/settings')
        if (active) setCompany(data)
      } catch {
        /* not logged in */
      } finally {
        if (active) setReady(true)
      }
    }
    boot()
    return () => {
      active = false
    }
  }, [setCompany])

  const onboard = useCallback(
    async (payload: unknown) => {
      const { data } = await api.post<AuthResponse>('/api/onboarding', payload)
      resetCache()
      setImpersonation(null) // a real sign-in replaces any leftover per-tab admin session
      setToken(data.token)
      setCompany(data.company)
    },
    [setCompany, resetCache],
  )

  const login = useCallback(
    async (slug: string, password: string) => {
      const { data } = await api.post<AuthResponse>('/api/auth/login', { slug, password })
      resetCache()
      toast.dismiss('session-notice')
      setImpersonation(null) // a real sign-in replaces any leftover per-tab admin session
      setToken(data.token)
      setCompany(data.company)
    },
    [setCompany, resetCache],
  )

  const logout = useCallback(() => {
    clearSessionToken()
    setCompanyState(null)
    resetCache()
  }, [resetCache])

  const value = useMemo<AuthState>(
    () => ({ company, ready, onboard, login, logout, setCompany }),
    [company, ready, onboard, login, logout, setCompany],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
