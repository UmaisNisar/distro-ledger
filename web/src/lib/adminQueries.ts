import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { adminApi, setAdminToken } from './adminApi'
import type {
  AdminAuth,
  AdminCredentials,
  AdminMe,
  AdminStats,
  AuditEntry,
  AuthResponse,
  CompanyAdmin,
  CompanyCredentials,
  CompanyDetail,
  CompanyUpdate,
  CopyCustomersResult,
  Paged,
  PlatformAdmin,
} from './types'

// Every admin key starts with 'admin' so sign-out can drop the whole cache.
export const adminKeys = {
  all: ['admin'] as const,
  me: ['admin', 'me'] as const,
  stats: ['admin', 'stats'] as const,
  companies: ['admin', 'companies'] as const,
  company: (id: string) => ['admin', 'company', id] as const,
  admins: ['admin', 'admins'] as const,
  activity: (tenantId: string, page: number) => ['admin', 'activity', tenantId, page] as const,
}

const base = '/api/admin'

// ---------- Reads ----------
export function useAdminMe() {
  return useQuery({
    queryKey: adminKeys.me,
    queryFn: async () => (await adminApi.get<AdminMe>(`${base}/me`)).data,
  })
}

export function useAdminStats() {
  return useQuery({
    queryKey: adminKeys.stats,
    queryFn: async () => (await adminApi.get<AdminStats>(`${base}/stats`)).data,
  })
}

export function useCompanies() {
  return useQuery({
    queryKey: adminKeys.companies,
    queryFn: async () => (await adminApi.get<CompanyAdmin[]>(`${base}/companies`)).data,
  })
}

export function useCompanyDetail(id: string | undefined) {
  return useQuery({
    queryKey: adminKeys.company(id ?? ''),
    queryFn: async () => (await adminApi.get<CompanyDetail>(`${base}/companies/${id}`)).data,
    enabled: !!id,
    retry: false,
  })
}

export function useAdmins() {
  return useQuery({
    queryKey: adminKeys.admins,
    queryFn: async () => (await adminApi.get<PlatformAdmin[]>(`${base}/admins`)).data,
  })
}

/** Events per page. The activity list always shows this many fixed slots. */
export const ACTIVITY_PAGE_SIZE = 15

export function useActivity(tenantId: string, page: number) {
  return useQuery({
    queryKey: adminKeys.activity(tenantId, page),
    queryFn: async () =>
      (
        await adminApi.get<Paged<AuditEntry>>(`${base}/activity`, {
          params: { tenantId: tenantId || undefined, page, pageSize: ACTIVITY_PAGE_SIZE },
        })
      ).data,
    placeholderData: keepPreviousData,
  })
}

// ---------- Company writes ----------
/** Company list, totals and the audit feed all move together after a write. */
function useInvalidateCompanyLists() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.companies }),
      qc.invalidateQueries({ queryKey: adminKeys.stats }),
      qc.invalidateQueries({ queryKey: ['admin', 'activity'] }),
    ])
}

export function useCreateCompany() {
  const invalidate = useInvalidateCompanyLists()
  return useMutation({
    mutationFn: async (body: unknown) =>
      (await adminApi.post<CompanyCredentials>(`${base}/companies`, body)).data,
    onSuccess: () => invalidate(),
  })
}

export function useUpdateCompany(id: string) {
  const qc = useQueryClient()
  const invalidate = useInvalidateCompanyLists()
  return useMutation({
    mutationFn: async (body: CompanyUpdate) =>
      (await adminApi.put<CompanyDetail>(`${base}/companies/${id}`, body)).data,
    onSuccess: (data) => {
      qc.setQueryData(adminKeys.company(id), data)
      return invalidate()
    },
  })
}

export function useResetPassword(id: string) {
  return useMutation({
    mutationFn: async (password: string | null) =>
      (await adminApi.post<CompanyCredentials>(`${base}/companies/${id}/reset-password`, { password })).data,
  })
}

export function useSetSuspended(id: string) {
  const qc = useQueryClient()
  const invalidate = useInvalidateCompanyLists()
  return useMutation({
    mutationFn: async (suspend: boolean) =>
      adminApi.post(`${base}/companies/${id}/${suspend ? 'suspend' : 'unsuspend'}`),
    onSuccess: () =>
      Promise.all([qc.invalidateQueries({ queryKey: adminKeys.company(id) }), invalidate()]),
  })
}

export function useImpersonate(id: string) {
  return useMutation({
    mutationFn: async () => (await adminApi.post<AuthResponse>(`${base}/companies/${id}/impersonate`)).data,
  })
}

export function useCopyCustomers(id: string) {
  const qc = useQueryClient()
  const invalidate = useInvalidateCompanyLists()
  return useMutation({
    mutationFn: async (sourceCompanyId: string) =>
      (await adminApi.post<CopyCustomersResult>(`${base}/companies/${id}/copy-customers`, { sourceCompanyId })).data,
    onSuccess: () =>
      Promise.all([qc.invalidateQueries({ queryKey: adminKeys.company(id) }), invalidate()]),
  })
}

/** The caller navigates away first; the deleted company's detail is left to garbage collection. */
export function useDeleteCompany() {
  const invalidate = useInvalidateCompanyLists()
  return useMutation({
    mutationFn: async (id: string) => adminApi.delete(`${base}/companies/${id}`),
    onSuccess: () => invalidate(),
  })
}

// ---------- Admin accounts ----------
export function useCreateAdmin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: { username: string; password: string | null }) =>
      (await adminApi.post<AdminCredentials>(`${base}/admins`, body)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.admins }),
  })
}

export function useDeleteAdmin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => adminApi.delete(`${base}/admins/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.admins }),
  })
}

export function useChangeAdminPassword() {
  return useMutation({
    // The server revokes the old token on a password change and returns a fresh one.
    mutationFn: async (body: { currentPassword: string; newPassword: string }) =>
      (await adminApi.post<AdminAuth>(`${base}/me/password`, body)).data,
    onSuccess: (data) => setAdminToken(data.token),
  })
}
