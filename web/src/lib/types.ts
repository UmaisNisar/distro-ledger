export type PaymentStatus = 'Unpaid' | 'Partial' | 'Paid'
export type PaymentMethod = 'Cash' | 'Bank' | 'Cheque' | 'Credit' | 'Other'

export interface Company {
  id: string
  name: string
  slug: string
  themeColor: string
  currencyCode: string
  currencySymbol: string
  taxIdLabel: string
  invoicePrefix: string
  address?: string | null
  phone?: string | null
  city?: string | null
  logoUrl?: string | null
}

export interface AuthResponse {
  token: string
  expiresAt: string
  company: Company
}

export interface Customer {
  id: string
  name: string
  taxId?: string | null
  otherIds?: string | null
  phone?: string | null
  address?: string | null
  city?: string | null
  totalSales: number
  createdAt: string
}

export interface Sale {
  id: string
  invoiceNumber: string
  date: string
  customerId: string
  customerName: string
  amount: number
  amountPaid: number
  outstanding: number
  paymentStatus: PaymentStatus
  paymentMethod?: PaymentMethod | null
  notes?: string | null
  createdAt: string
}

export interface Paged<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface MonthTotal {
  month: number
  monthName: string
  total: number
  transactions: number
}

export interface MonthlySummary {
  year: number
  months: MonthTotal[]
  yearTotal: number
  yearTransactions: number
}

export interface Overview {
  monthSales: number
  monthTransactions: number
  yearSales: number
  totalOutstanding: number
  customerCount: number
  trend: MonthTotal[]
}

export interface MonthBreakdown {
  month: number
  monthName: string
  sales: number
  transactions: number
}

export interface CustomerSummary {
  customerId: string
  customerName: string
  year: number
  yearSales: number
  yearTransactions: number
  months: MonthBreakdown[]
}

export interface ReceivableCustomer {
  customerId: string
  customerName: string
  outstanding: number
  openInvoices: number
  oldestDate?: string | null
  current: number
  days31To60: number
  days61To90: number
  days90Plus: number
}

export interface Receivables {
  totalOutstanding: number
  customers: ReceivableCustomer[]
}

export interface InvoiceDoc {
  company: Company
  customer: Customer
  sale: Sale
}

export interface ImportResult {
  imported: number
  skipped: number
  errors: string[]
  /** Rows that imported with an assumption (e.g. blank date → today). */
  warnings?: string[]
}

// ---------- Admin ----------
export interface AdminAuth {
  token: string
  expiresAt: string
  username: string
}

/** One row of GET /api/admin/companies (also returned inside credentials). */
export interface CompanyAdmin {
  id: string
  name: string
  slug: string
  currencyCode: string
  currencySymbol: string
  isSuspended: boolean
  customers: number
  sales: number
  salesTotal: number
  outstanding: number
  lastSaleAt?: string | null
  lastLoginAt?: string | null
  createdAt: string
}

export interface CompanyCredentials {
  company: CompanyAdmin
  slug: string
  password: string
}

export interface AdminMonthTotal {
  year: number
  month: number
  total: number
  count: number
}

export interface AdminRecentSale {
  invoiceNumber: string
  date: string
  customerName: string
  amount: number
  paymentStatus: PaymentStatus
}

export interface CompanyDetail {
  id: string
  name: string
  slug: string
  themeColor: string
  currencyCode: string
  currencySymbol: string
  taxIdLabel: string
  invoicePrefix: string
  address?: string | null
  phone?: string | null
  city?: string | null
  isSuspended: boolean
  createdAt: string
  lastLoginAt?: string | null
  customers: number
  sales: number
  salesTotal: number
  outstanding: number
  lastSaleAt?: string | null
  /** Always 12 months, oldest first. */
  monthly: AdminMonthTotal[]
  /** Up to 10, newest first. */
  recentSales: AdminRecentSale[]
}

export interface CompanyUpdate {
  name: string
  slug: string
  themeColor: string
  currencyCode: string
  currencySymbol: string
  taxIdLabel: string
  invoicePrefix: string
  address?: string | null
  phone?: string | null
  city?: string | null
}

export interface AdminStats {
  companies: number
  activeCompanies: number
  suspendedCompanies: number
  customers: number
  sales: number
  salesTotal: number
  outstandingTotal: number
  sales30d: number
  salesTotal30d: number
  newCompanies30d: number
}

export interface AdminMe {
  username: string
  isConfigAdmin: boolean
}

export interface PlatformAdmin {
  id: string
  username: string
  createdAt: string
  lastLoginAt?: string | null
  isYou: boolean
}

export interface AdminCredentials {
  admin: PlatformAdmin
  username: string
  password: string
}

export interface CopyCustomersResult {
  imported: number
  skipped: number
}

export type AuditOperation = 'INSERT' | 'UPDATE' | 'DELETE'

export interface AuditEntry {
  id: number
  occurredAt: string
  tableName: string
  operation: AuditOperation | string
  recordId?: string | null
  tenantId?: string | null
  changedCols?: string[] | null
  summary?: string | null
}
