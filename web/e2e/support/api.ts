import { expect, type APIRequestContext, type Page } from '@playwright/test'
import { ADMIN_PASSWORD, ADMIN_USERNAME } from './env'

// Seeding goes straight to the API (through the Vite proxy) so each test only drives the UI for
// the flow it is actually testing.

let counter = 0
/** Unique, slug-safe id so tests never collide in the shared InMemory database. */
export function uid(prefix = 'e2e'): string {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 6)}`
}

/** Today as yyyy-MM-dd in the runner's local timezone (the browser uses the same one). */
export function today(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export interface SeededCompany {
  id: string
  name: string
  slug: string
  password: string
  token: string
}

export async function createCompany(request: APIRequestContext, opts: { name?: string; slug?: string } = {}): Promise<SeededCompany> {
  const slug = opts.slug ?? uid('co')
  const name = opts.name ?? `Co ${slug}`
  const password = 'secret-pass-1'
  const res = await request.post('/api/onboarding', {
    data: {
      name,
      slug,
      password,
      themeColor: '#17613F',
      currencyCode: 'PKR',
      currencySymbol: 'Rs',
      taxIdLabel: 'NTN #',
      invoicePrefix: 'INV',
    },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
  const body = await res.json()
  return { id: body.company.id, name, slug, password, token: body.token }
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}` }
}

export async function addCustomer(request: APIRequestContext, token: string, name: string, extra: Record<string, string> = {}) {
  const res = await request.post('/api/customers', { headers: auth(token), data: { name, ...extra } })
  expect(res.ok(), await res.text()).toBeTruthy()
  return (await res.json()) as { id: string; name: string }
}

export async function addSale(
  request: APIRequestContext,
  token: string,
  sale: { customerId: string; amount: number; amountPaid: number; date?: string },
) {
  const res = await request.post('/api/sales', {
    headers: auth(token),
    data: { date: sale.date ?? today(), paymentStatus: 'Unpaid', paymentMethod: null, notes: null, ...sale },
  })
  expect(res.ok(), await res.text()).toBeTruthy()
  return (await res.json()) as { id: string; invoiceNumber: string }
}

export async function adminToken(request: APIRequestContext, username = ADMIN_USERNAME, password = ADMIN_PASSWORD): Promise<string> {
  const res = await request.post('/api/admin/login', { data: { username, password } })
  expect(res.ok(), await res.text()).toBeTruthy()
  return (await res.json()).token
}

export async function adminGet<T>(request: APIRequestContext, token: string, path: string): Promise<T> {
  const res = await request.get(path, { headers: auth(token) })
  expect(res.ok(), await res.text()).toBeTruthy()
  return (await res.json()) as T
}

/**
 * Start the tab already signed in. Seeds localStorage once per tab (guarded by sessionStorage),
 * so a later sign-out in the test is not undone by the next navigation.
 */
async function seedStorage(page: Page, key: string, value: string) {
  await page.addInitScript(
    ([k, v]) => {
      const flag = `__e2e_seeded_${k}`
      if (sessionStorage.getItem(flag)) return
      localStorage.setItem(k, v)
      sessionStorage.setItem(flag, '1')
    },
    [key, value] as const,
  )
}

export const signInCompany = (page: Page, token: string) => seedStorage(page, 'dl_token', token)
export const signInAdmin = (page: Page, token: string) => seedStorage(page, 'dl_admin_token', token)
