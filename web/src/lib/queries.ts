import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, apiStatus } from './api'
import type {
  Company,
  Customer,
  CustomerSummary,
  ImportResult,
  InvoiceDoc,
  MonthlySummary,
  Overview,
  Paged,
  Receivables,
  Sale,
} from './types'

// ---------- Dashboard ----------
export function useOverview() {
  return useQuery({
    queryKey: ['overview'],
    queryFn: async () => (await api.get<Overview>('/api/dashboard/overview')).data,
    placeholderData: keepPreviousData,
  })
}

export function useMonthlySummary(year: number) {
  return useQuery({
    queryKey: ['summary', year],
    queryFn: async () => (await api.get<MonthlySummary>(`/api/dashboard/summary?year=${year}`)).data,
    placeholderData: keepPreviousData,
  })
}

// ---------- Sales ----------
export interface SalesFilter {
  year?: number
  month?: number
  customerId?: string
  status?: string
  q?: string
  page?: number
  pageSize?: number
}

export function useSales(filter: SalesFilter) {
  const params = new URLSearchParams()
  if (filter.year) params.set('year', String(filter.year))
  if (filter.month) params.set('month', String(filter.month))
  if (filter.customerId) params.set('customerId', filter.customerId)
  if (filter.status) params.set('status', filter.status)
  if (filter.q) params.set('q', filter.q)
  params.set('page', String(filter.page ?? 1))
  params.set('pageSize', String(filter.pageSize ?? 50))
  return useQuery({
    queryKey: ['sales', filter],
    queryFn: async () => (await api.get<Paged<Sale>>(`/api/sales?${params}`)).data,
    placeholderData: keepPreviousData,
  })
}

function invalidateSales(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['sales'] })
  qc.invalidateQueries({ queryKey: ['overview'] })
  qc.invalidateQueries({ queryKey: ['summary'] })
  qc.invalidateQueries({ queryKey: ['receivables'] })
  qc.invalidateQueries({ queryKey: ['customers'] })
  // A customer's detail tiles and monthly chart are built from its sales too.
  qc.invalidateQueries({ queryKey: ['customer'] })
  qc.invalidateQueries({ queryKey: ['customer-summary'] })
  // Single-sale views (edit drawer lookup, printable invoice) show amounts, status and notes.
  qc.invalidateQueries({ queryKey: ['sale'] })
  qc.invalidateQueries({ queryKey: ['invoice'] })
}

/** Drops the cached single-sale views of one sale, so reopening them never flashes the old
 * amounts/status while the refetch runs (an invalidated query still shows its stale data). */
function forgetSale(qc: ReturnType<typeof useQueryClient>, id: string | undefined) {
  if (!id) return
  qc.removeQueries({ queryKey: ['sale', id] })
  qc.removeQueries({ queryKey: ['invoice', id] })
}

/** Retry once on network/5xx, never on a 404 (the record is gone, retrying only delays the message). */
function retryUnlessNotFound(failureCount: number, error: unknown) {
  return apiStatus(error) !== 404 && failureCount < 1
}

export function useSaveSale() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: unknown }) => {
      if (id) return (await api.put<Sale>(`/api/sales/${id}`, body)).data
      return (await api.post<Sale>('/api/sales', body)).data
    },
    onSuccess: (_sale, { id }) => {
      forgetSale(qc, id)
      invalidateSales(qc)
    },
  })
}

export function useDeleteSale() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/api/sales/${id}`),
    onSuccess: (_r, id) => {
      forgetSale(qc, id)
      invalidateSales(qc)
    },
  })
}

/** One sale by id, from any month (used to open the edit drawer from other pages). */
export function useSale(id: string | undefined) {
  return useQuery({
    queryKey: ['sale', id],
    enabled: !!id,
    queryFn: async () => (await api.get<Sale>(`/api/sales/${id}`)).data,
    retry: retryUnlessNotFound,
  })
}

export function useInvoice(id: string | undefined) {
  return useQuery({
    queryKey: ['invoice', id],
    enabled: !!id,
    queryFn: async () => (await api.get<InvoiceDoc>(`/api/sales/${id}/invoice`)).data,
    retry: retryUnlessNotFound,
  })
}

// ---------- Customers ----------
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Customer ids are GUIDs; anything else (a mistyped URL) is not worth a request. */
export const isCustomerId = (id: string | undefined): id is string => !!id && GUID.test(id)
// A missing customer stays missing: fail at once instead of retrying a 404.
const customerRetry = (failures: number, error: unknown) => failures < 1 && apiStatus(error) !== 404

export function useCustomers(q?: string) {
  return useQuery({
    queryKey: ['customers', q ?? ''],
    queryFn: async () =>
      (await api.get<Customer[]>(`/api/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`)).data,
    placeholderData: keepPreviousData,
  })
}

// No placeholderData on the two below: showing the previous customer's data under a newly
// selected one mixes two customers on screen.
export function useCustomer(id: string | undefined) {
  return useQuery({
    queryKey: ['customer', id],
    enabled: isCustomerId(id),
    queryFn: async () => (await api.get<Customer>(`/api/customers/${id}`)).data,
    retry: customerRetry,
  })
}

export function useCustomerSummary(id: string | undefined, year: number) {
  return useQuery({
    queryKey: ['customer-summary', id, year],
    enabled: isCustomerId(id),
    queryFn: async () =>
      (await api.get<CustomerSummary>(`/api/customers/${id}/summary?year=${year}`)).data,
    retry: customerRetry,
  })
}

export function useSaveCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id?: string; body: unknown }) => {
      if (id) return (await api.put<Customer>(`/api/customers/${id}`, body)).data
      return (await api.post<Customer>('/api/customers', body)).data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] })
      qc.invalidateQueries({ queryKey: ['customer'] })
      qc.invalidateQueries({ queryKey: ['overview'] })
    },
  })
}

export function useDeleteCustomer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await api.delete(`/api/customers/${id}`)
      } catch (e) {
        // Already gone (e.g. deleted in another tab) is the end state the user asked for.
        if (apiStatus(e) !== 404) throw e
      }
    },
    onSuccess: (_r, id) => {
      // Take the customer out of every cached list now, so nothing can select it again while
      // the lists refetch.
      qc.setQueriesData<Customer[]>({ queryKey: ['customers'] }, (old) => old?.filter((c) => c.id !== id))
      void qc.invalidateQueries({ queryKey: ['customers'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
    },
  })
}

/**
 * Drops a deleted customer's cached detail. Call only once no mounted view reads it: a view
 * whose query is removed under it fetches the customer again (404).
 */
export function forgetCustomer(qc: ReturnType<typeof useQueryClient>, id: string) {
  qc.removeQueries({ queryKey: ['customer', id] })
  qc.removeQueries({ queryKey: ['customer-summary', id] })
}

// ---------- Receivables ----------
export function useReceivables() {
  return useQuery({
    queryKey: ['receivables'],
    queryFn: async () => (await api.get<Receivables>('/api/receivables')).data,
    placeholderData: keepPreviousData,
  })
}

// ---------- Settings ----------
export function useUpdateSettings() {
  return useMutation({
    mutationFn: async (body: unknown) => (await api.put<Company>('/api/settings', body)).data,
  })
}

// ---------- Import ----------
export function useImportSales() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return (await api.post<ImportResult>('/api/import/sales', form)).data
    },
    onSuccess: () => invalidateSales(qc),
  })
}

export function useImportCustomers() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData()
      form.append('file', file)
      return (await api.post<ImportResult>('/api/import/customers', form)).data
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customers'] }),
  })
}
