import { toast } from 'sonner'
import { apiErrorMessage, apiStatus } from './api'

export const notify = {
  success: (msg: string) => toast.success(msg),
  error: (msg: string) => toast.error(msg),
  info: (msg: string) => toast(msg),
  // 403s (suspended company) share one toast id with the global API handler so
  // the same message never stacks twice.
  fromError: (e: unknown, fallback?: string) =>
    toast.error(apiErrorMessage(e, fallback), apiStatus(e) === 403 ? { id: 'api-403' } : undefined),
}
