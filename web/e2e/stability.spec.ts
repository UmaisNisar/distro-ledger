import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { addCustomer, addSale, adminToken, createCompany, signInAdmin, signInCompany, uid, type SeededCompany } from './support/api'
import { clickUntil, expect, test } from './support/fixtures'

/*
 * "Zero jumpiness" guard. The design rules (fixed-height lists, static cards, reserved text lines,
 * overlays that never push, the same frame across states) are checked three ways:
 *
 * 1. Box stability: the key containers of a page are measured (document coordinates) in a first
 *    state, the state changes (page, month, filter, search, customer, company, loading -> loaded,
 *    overlay open/closed) and every container must keep its x, y, width and height (<= 1px).
 * 2. Layout shift: a PerformanceObserver collects layout-shift entries that had no recent input;
 *    while a page loads its data their sum must stay <= 0.001. Data requests are held at a gate
 *    (released by the test, not by a timer) so the skeleton -> content swap is always exercised.
 * 3. Width: the document never scrolls sideways, and widths/x positions are part of every box.
 *
 * Every test runs in desktop and desktop-dark, and again as an "@phone" twin in the phone project.
 */

// Real (classic) scrollbars, so a lost scrollbar gutter shows up as a width change.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

const YEAR = new Date().getFullYear()
const FULL_MONTH = 5 // 37 sales: ledger pages of 12, 12, 12 and a 1-row last page
const SHORT_MONTH = 4 // 3 sales
const EMPTY_MONTH = 3 // no sales
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May']
const LONG_NAME = 'Al-Madina General Store & Wholesale Distributors (Pvt) Ltd, Karachi Branch'
const TOLERANCE = 1
const fixture = (name: string) => path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', name)
const day = (month: number, d: number) => `${YEAR}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`

// ---------------------------------------------------------------------------------------------
// Seed data: created once per worker through the API and only read by the tests.

interface Seed {
  big: SeededCompany // 14 customers, 37 sales in May, 3 in April
  small: SeededCompany // 1 customer, 2 sales
  empty: SeededCompany // nothing at all
  many: { id: string; name: string } // 25 sales this year (3 detail pages), very long name
  few: { id: string; name: string } // 1 sale
  none: { id: string; name: string } // 0 sales
  saleId: string
}

let seeding: Promise<Seed> | undefined
const seed = (request: APIRequestContext) => (seeding ??= seedAll(request))

async function seedAll(request: APIRequestContext): Promise<Seed> {
  const big = await createCompany(request)
  const many = await addCustomer(request, big.token, LONG_NAME, { taxId: 'NT-1001', city: 'Karachi' })
  const few = await addCustomer(request, big.token, 'Few Sales Shop', { city: 'Lahore' })
  const none = await addCustomer(request, big.token, 'No Sales Kiryana')
  const others = []
  for (let i = 1; i <= 11; i++) others.push(await addCustomer(request, big.token, `Shop ${String(i).padStart(2, '0')}`))
  const buyers = [...Array.from({ length: 25 }, () => many), few, ...others]
  let saleId = ''
  for (const [i, c] of buyers.entries()) {
    // Mixed statuses (12 Partial = exactly one page) and some 7-digit amounts.
    const amount = i % 5 === 0 ? 1_250_000 + i : 1_000 + i * 137
    const amountPaid = i % 3 === 0 ? amount : i % 3 === 1 ? 0 : Math.round(amount / 2)
    const s = await addSale(request, big.token, { customerId: c.id, amount, amountPaid, date: day(FULL_MONTH, 1 + (i % 28)) })
    saleId ||= s.id
  }
  for (let i = 0; i < 3; i++) {
    await addSale(request, big.token, { customerId: others[i].id, amount: 2_000 + i, amountPaid: 0, date: day(SHORT_MONTH, 10 + i) })
  }
  const small = await createCompany(request)
  const solo = await addCustomer(request, small.token, 'Solo Shop')
  await addSale(request, small.token, { customerId: solo.id, amount: 5_000, amountPaid: 0, date: day(FULL_MONTH, 3) })
  await addSale(request, small.token, { customerId: solo.id, amount: 1_500, amountPaid: 1_500, date: day(FULL_MONTH, 4) })
  const empty = await createCompany(request)
  return { big, small, empty, many, few, none, saleId }
}

// ---------------------------------------------------------------------------------------------
// Measuring.

type Box = { x: number; y: number; w: number; h: number }
type Frame = Record<string, Box | null>
type Targets = (p: Page) => Record<string, Locator>

async function measure(targets: Record<string, Locator>): Promise<Frame> {
  const frame: Frame = {}
  for (const [name, loc] of Object.entries(targets)) {
    const el = loc.first()
    frame[name] = (await el.count()) === 0 ? null : await el.evaluate((e) => {
      const r = e.getBoundingClientRect()
      return r.width || r.height ? { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height } : null
    })
  }
  return frame
}

const r1 = (n: number) => Math.round(n * 10) / 10

/**
 * Records the first state of a page's containers, then compares every later state with it.
 * Differences are collected (not thrown) so one run lists everything that moved, by how much.
 */
class Stability {
  private base: { label: string; frame: Frame } | null = null
  readonly moves: string[] = []
  constructor(private readonly page: Page, private readonly targets: Targets) {}

  async snap(label: string, page: Page = this.page) {
    await animationsDone(page)
    const frame = await measure(this.targets(page))
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    if (overflow > TOLERANCE) this.moves.push(`${label}: page scrolls sideways by ${overflow}px`)
    if (!this.base) {
      this.base = { label, frame }
      return
    }
    for (const key of Object.keys(frame)) {
      const a = this.base.frame[key]
      const b = frame[key]
      const at = `${this.base.label} -> ${label}: ${key}`
      if (!a && !b) continue
      if (!a || !b) {
        this.moves.push(`${at} ${a ? 'disappears' : 'appears'}${b ? ` (h ${r1(b.h)})` : ''}`)
        continue
      }
      for (const d of ['y', 'h', 'x', 'w'] as const) {
        const delta = b[d] - a[d]
        if (Math.abs(delta) > TOLERANCE) this.moves.push(`${at}.${d} ${r1(a[d])} -> ${r1(b[d])} (${delta > 0 ? '+' : ''}${r1(delta)}px)`)
      }
    }
  }

  check() {
    expect.soft(this.moves, 'containers moved, resized, appeared or disappeared between states').toEqual([])
  }
}

/** Finite CSS animations/transitions (entrances, drawers) have finished; infinite ones (skeleton pulse, spinners) are ignored. */
async function animationsDone(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
        .map((a) => a.finished.catch(() => undefined)),
    ),
  )
}

/** Data has arrived and been rendered: network quiet, no skeleton left. */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle')
  await expect(page.locator('.skeleton').locator('visible=true')).toHaveCount(0)
}

/** Collects layout shifts that were not caused by user input, from the first paint on. */
async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    type Shift = { value: number; hadRecentInput: boolean; sources: { node: Node | null }[] }
    const w = window as unknown as { __shifts: { value: number; nodes: string[] }[] }
    w.__shifts = []
    const describe = (n: Node | null) => {
      if (!(n instanceof Element)) return n?.nodeName ?? '?'
      const cls = typeof n.className === 'string' ? n.className.split(/\s+/).filter(Boolean).slice(0, 4).join('.') : ''
      const text = (n.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32)
      return `${n.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${text ? ` "${text}"` : ''}`
    }
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as Shift[]) {
        if (!e.hadRecentInput) w.__shifts.push({ value: e.value, nodes: e.sources.map((s) => describe(s.node)) })
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })
}

async function expectNoShift(page: Page) {
  const shifts = await page.evaluate(() => (window as unknown as { __shifts: { value: number; nodes: string[] }[] }).__shifts)
  const total = shifts.reduce((s, x) => s + x.value, 0)
  const detail = shifts.map((s) => `  ${s.value.toFixed(4)}  ${s.nodes.join(' | ')}`).join('\n')
  expect.soft(total, `cumulative layout shift without input:\n${detail}`).toBeLessThanOrEqual(0.001)
}

/** Holds matching API requests until the returned function is called. */
async function holdApi(page: Page, pattern: RegExp, skip = 0) {
  let release!: () => void
  const open = new Promise<void>((r) => (release = r))
  await page.route(
    (url) => pattern.test(url.pathname),
    async (route) => {
      if (skip > 0) {
        skip -= 1
        return route.continue()
      }
      await open
      await route.continue()
    },
  )
  return release
}

// Everything but the boot calls (/api/settings for a company, /api/admin/me for an admin).
const COMPANY_DATA = /^\/api\/(?!settings$|auth\/)/
const ADMIN_DATA = /^\/api\/admin\/(?!me$|login$)/

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 640

/** Defines the test for the desktop projects and an @phone twin for the phone project. */
function stab(name: string, body: Parameters<typeof test>[2]) {
  test(name, body)
  test(`${name} @phone`, body)
}

// ---------------------------------------------------------------------------------------------
// Containers per page.

const panelWith = (p: Page, heading: string) =>
  p.locator('main .panel').filter({ has: p.getByRole('heading', { name: heading, exact: true }) })
const next = (p: Page) => p.getByRole('button', { name: 'Next', exact: true })

const T = {
  dashboard: (p: Page) => ({
    kpis: p.locator('main .grid').first(),
    chart: panelWith(p, 'Monthly sales'),
    topCustomers: panelWith(p, 'Top customers'),
    latestSales: panelWith(p, 'Latest sales'),
  }),
  sales: (p: Page) => ({
    header: p.locator('main header').first(),
    filters: p.getByRole('textbox', { name: 'Search sales' }),
    list: p.locator('main .panel').first(),
    pager: next(p),
  }),
  customers: (p: Page) => {
    const detail = p.locator('main .panel').filter({ hasText: /Sales by month/ })
    return {
      list: p.locator('main .panel').filter({ has: p.getByPlaceholder('Search name or tax ID…') }),
      detail,
      salesList: detail.locator('xpath=following-sibling::div[1]'),
      pager: next(p),
    }
  },
  receivables: (p: Page) => ({
    // The row of three KPI tiles (StatTileSkeleton while loading has no label to find a tile by).
    tiles: p.locator('main .grid').first(),
    list: p.locator('main .panel').locator('visible=true').last(),
  }),
  invoice: (p: Page) => ({
    toolbar: p.getByRole('button', { name: /Print/ }),
    paper: p.getByText('INVOICE', { exact: true }).locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]'),
  }),
  settings: (p: Page) => ({
    company: p.locator('main .panel').nth(0),
    branding: p.locator('main .panel').nth(1),
    save: p.getByRole('button', { name: 'Save changes' }),
    data: p.locator('main .panel').nth(2),
  }),
  adminOverview: (p: Page) => ({ tiles: p.locator('main .grid').first(), topCompanies: panelWith(p, 'Top companies') }),
  adminCompanies: (p: Page) => ({ list: p.locator('main .panel').first() }),
  adminCompany: (p: Page) => ({
    tiles: p.locator('main .grid').nth(0),
    body: p.locator('main .grid').nth(1),
    chart: panelWith(p, 'Last 12 months'),
    recentSales: panelWith(p, 'Recent sales'),
    actions: p.locator('main .panel').filter({ hasText: 'Open as company' }),
  }),
  adminList: (p: Page) => ({ list: p.locator('main .panel').first(), pager: next(p) }),
}

// ---------------------------------------------------------------------------------------------
// 1 + 2. Loading -> loaded: same boxes, no layout shift.

type LoadCase = {
  name: string
  as: 'company' | 'admin'
  path: (s: Seed) => string
  hold?: RegExp
  skip?: number
  targets: Targets
}

const LOADS: LoadCase[] = [
  { name: 'dashboard', as: 'company', path: () => '/', hold: COMPANY_DATA, targets: T.dashboard },
  { name: 'sales', as: 'company', path: () => `/sales?year=${YEAR}&month=${FULL_MONTH}`, hold: COMPANY_DATA, targets: T.sales },
  { name: 'customer detail', as: 'company', path: (s) => `/customers/${s.many.id}`, hold: COMPANY_DATA, targets: T.customers },
  { name: 'receivables', as: 'company', path: () => '/receivables', hold: COMPANY_DATA, targets: T.receivables },
  { name: 'invoice', as: 'company', path: (s) => `/invoice/${s.saleId}`, hold: COMPANY_DATA, targets: T.invoice },
  { name: 'settings', as: 'company', path: () => '/settings', targets: T.settings },
  { name: 'admin overview', as: 'admin', path: () => '/admin', hold: ADMIN_DATA, targets: T.adminOverview },
  { name: 'admin companies', as: 'admin', path: () => '/admin/companies', hold: ADMIN_DATA, targets: T.adminCompanies },
  { name: 'admin company detail', as: 'admin', path: (s) => `/admin/companies/${s.big.id}`, hold: ADMIN_DATA, targets: T.adminCompany },
  { name: 'admin admins', as: 'admin', path: () => '/admin/admins', hold: ADMIN_DATA, targets: T.adminList },
  { name: 'admin activity', as: 'admin', path: () => '/admin/activity', hold: ADMIN_DATA, targets: T.adminList },
  // The account page reads /api/admin/me itself, after the boot call (sent twice under StrictMode in dev): let those through.
  { name: 'admin account', as: 'admin', path: () => '/admin/account', hold: /^\/api\/admin\/me$/, skip: 2, targets: (p) => ({ panel: p.locator('main .panel').first() }) },
]

for (const c of LOADS) {
  stab(`load: ${c.name} keeps its boxes from skeleton to content, without layout shift`, async ({ page, request }) => {
    const s = await seed(request)
    if (c.as === 'company') await signInCompany(page, s.big.token)
    else await signInAdmin(page, await adminToken(request))
    await watchShifts(page)
    const release = c.hold ? await holdApi(page, c.hold, c.skip) : () => {}
    const st = new Stability(page, c.targets)

    await page.goto(c.path(s))
    if (c.hold) {
      // The page's own loading state is on screen: the boot splash (shown before the page and its
      // frame exist) is gone and a skeleton or spinner is visible.
      await expect(page.locator('[data-splash]')).toHaveCount(0)
      await expect(page.locator('.skeleton, .loading').locator('visible=true').first()).toBeVisible()
      await st.snap('loading')
    }
    release()
    await settle(page)
    await st.snap('loaded')
    await expectNoShift(page)
    st.check()
  })
}

// ---------------------------------------------------------------------------------------------
// 1. State changes on company pages.

async function openAs(page: Page, co: SeededCompany, url: string) {
  await signInCompany(page, co.token)
  await page.goto(url)
  await settle(page)
}

async function pickMonth(page: Page, month: number) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Month', exact: true }).click()
    await page.getByRole('option', { name: MONTH_NAMES[month - 1], exact: true }).click()
  } else {
    await page.getByRole('button', { name: MONTH_NAMES[month - 1].slice(0, 3), exact: true }).click()
  }
}

stab('sales: a short last page keeps the list and the pager where a full page had them', async ({ page, request }) => {
  const s = await seed(request)
  await openAs(page, s.big, `/sales?year=${YEAR}&month=${FULL_MONTH}`)
  const st = new Stability(page, T.sales)
  await expect(page.getByText(/Page 1 of 4/)).toBeVisible()
  await st.snap('page 1 of 4')
  for (const n of [2, 3, 4]) {
    await next(page).click()
    await expect(page.getByText(new RegExp(`Page ${n} of 4`))).toBeVisible()
  }
  await st.snap('page 4 of 4 (1 row)')
  st.check()
})

stab('sales: switching month (37, 3, 0 sales) and year keeps every box', async ({ page, request }) => {
  const s = await seed(request)
  await openAs(page, s.big, `/sales?year=${YEAR}&month=${FULL_MONTH}`)
  const st = new Stability(page, T.sales)
  await st.snap('May (37)')
  await pickMonth(page, SHORT_MONTH)
  await expect(page.getByText('3 records in view')).toBeVisible()
  await settle(page)
  await st.snap('April (3)')
  await pickMonth(page, EMPTY_MONTH)
  await expect(page.getByText('0 records in view')).toBeVisible()
  await settle(page)
  await st.snap('March (0)')
  await page.getByRole('button', { name: 'Year', exact: true }).click()
  await page.getByRole('option', { name: String(YEAR - 1), exact: true }).click()
  await settle(page)
  await st.snap(`${YEAR - 1} (0)`)
  st.check()
})

stab('sales: a status filter and a no-match search keep the frame', async ({ page, request }) => {
  const s = await seed(request)
  await openAs(page, s.big, `/sales?year=${YEAR}&month=${FULL_MONTH}`)
  const st = new Stability(page, T.sales)
  await st.snap('All (37)')
  await page.getByRole('button', { name: 'Partial', exact: true }).click()
  await expect(page.getByText('12 records in view')).toBeVisible()
  await settle(page)
  await st.snap('Partial (12, one page)')
  await page.getByRole('textbox', { name: 'Search sales' }).fill('zz-no-such-sale')
  await expect(page.getByText('No matching sales').locator('visible=true')).toBeVisible()
  await st.snap('search, no results')
  st.check()
})

stab('dashboard: selecting other months in the chart keeps every box', async ({ page, request }) => {
  const s = await seed(request)
  await openAs(page, s.big, '/')
  const st = new Stability(page, T.dashboard)
  await st.snap('May selected')
  for (const m of ['April', 'January']) {
    await page.getByRole('button', { name: new RegExp(`^${m}:`) }).click()
    await expect(page.getByRole('button', { name: new RegExp(`^${m}:`) })).toHaveAttribute('aria-pressed', 'true')
    await st.snap(`${m} selected`)
  }
  st.check()
})

stab('dashboard: a busy, a small and an empty company get the same frame', async ({ page, request, freshPage }) => {
  const s = await seed(request)
  await openAs(page, s.big, '/')
  const st = new Stability(page, T.dashboard)
  await st.snap('14 customers, 40 sales')
  for (const [label, co] of [['1 customer, 2 sales', s.small], ['empty company', s.empty]] as const) {
    const p = await freshPage()
    await openAs(p, co, '/')
    await st.snap(label, p)
  }
  st.check()
})

stab('customers: switching customers and detail pages keeps every box', async ({ page, request }) => {
  const s = await seed(request)
  await openAs(page, s.big, `/customers/${s.many.id}`)
  const st = new Stability(page, T.customers)
  await expect(page.getByText(/Page 1 of 3/)).toBeVisible()
  await st.snap('25 sales, page 1 of 3')
  await next(page).click()
  await next(page).click()
  await expect(page.getByText(/Page 3 of 3/)).toBeVisible()
  await st.snap('25 sales, page 3 of 3')
  for (const c of [s.few, s.none]) {
    if (isPhone(page)) await page.getByRole('button', { name: 'All customers' }).click()
    await T.customers(page).list.getByRole('button', { name: new RegExp(c.name) }).click()
    await expect(page.getByRole('heading', { level: 2, name: c.name })).toBeVisible()
    await settle(page)
    await st.snap(c === s.few ? '1 sale' : '0 sales')
  }
  st.check()
})

stab('customers: the list keeps its height for one match and for no match', async ({ page, request }) => {
  const s = await seed(request)
  await openAs(page, s.big, '/customers')
  const st = new Stability(page, (p) => ({ list: T.customers(p).list }))
  await st.snap('14 customers')
  const search = page.getByPlaceholder('Search name or tax ID…')
  await search.fill('Few Sales')
  await expect(page.getByText('1 on file')).toBeVisible()
  await settle(page)
  await st.snap('1 match')
  await search.fill('zz-nobody')
  await expect(page.getByText('0 on file')).toBeVisible()
  await settle(page)
  await st.snap('no match')
  st.check()
})

stab('receivables: many, few and no balances get the same frame', async ({ page, request, freshPage }) => {
  const s = await seed(request)
  await openAs(page, s.big, '/receivables')
  const st = new Stability(page, T.receivables)
  await st.snap('~10 customers owing')
  for (const [label, co] of [['1 customer owing', s.small], ['all settled', s.empty]] as const) {
    const p = await freshPage()
    await openAs(p, co, '/receivables')
    await st.snap(label, p)
  }
  st.check()
})

stab('settings: a validation error, a save toast and an import result move nothing', async ({ page, request }) => {
  const co = await createCompany(request)
  await openAs(page, co, '/settings')
  const st = new Stability(page, T.settings)
  await st.snap('clean form')
  const name = page.getByRole('textbox', { name: 'Company name' })
  await name.fill('')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Required', { exact: true })).toBeVisible()
  await st.snap('name error')
  await name.fill('Steady Settings Co')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.locator('[data-sonner-toast]').first()).toBeVisible()
  await st.snap('saved toast')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import CSV' }).click()
  await (await chooser).setFiles(fixture('sales-import.csv'))
  await expect(page.getByRole('status').filter({ hasText: /imported/ })).toBeVisible()
  await st.snap('import result with row issues')
  st.check()
})

// ---------------------------------------------------------------------------------------------
// 4. Overlays float: drawers, dialogs, dropdowns and toasts never push or narrow the page.

const withTitle = (targets: Targets): Targets => (p) => ({
  title: p.locator('main h1').first(),
  action: p.locator('main header button').first(),
  ...targets(p),
})

stab('overlays: sales dropdown, drawer and confirm dialog do not push or narrow the page', async ({ page, request }) => {
  const s = await seed(request)
  await openAs(page, s.big, `/sales?year=${YEAR}&month=${FULL_MONTH}`)
  const st = new Stability(page, withTitle(T.sales))
  await st.snap('closed')
  await page.getByRole('button', { name: 'Year', exact: true }).click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await st.snap('year dropdown open')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toBeHidden()
  await page.getByRole('button', { name: 'New sale' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Record a sale' })
  await expect(sheet).toBeVisible()
  await st.snap('new sale drawer open')
  await sheet.getByRole('button', { name: 'Close' }).last().click()
  await expect(sheet).toBeHidden()
  await st.snap('drawer closed')
  st.check()
})

stab('overlays: customer edit drawer and delete dialog do not push or narrow the page', async ({ page, request }) => {
  const s = await seed(request)
  await openAs(page, s.big, `/customers/${s.many.id}`) // long page: real scrollbar
  const st = new Stability(page, withTitle(T.customers))
  await st.snap('closed')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Edit customer' })
  await expect(sheet).toBeVisible()
  await st.snap('edit drawer open')
  await sheet.getByRole('button', { name: 'Close' }).last().click()
  await expect(sheet).toBeHidden()
  await page.getByRole('button', { name: 'Delete customer' }).click()
  await expect(page.locator('.modal-box')).toBeVisible()
  await st.snap('delete dialog open')
  await page.locator('.modal-box').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.modal-box')).toBeHidden()
  await st.snap('dialog closed')
  st.check()
})

// ---------------------------------------------------------------------------------------------
// Public pages: errors, toasts and onboarding steps.

stab('login: field errors and a failed sign-in toast move nothing', async ({ page, guard }) => {
  guard.allow(401, /^\/api\/auth\/login$/)
  await page.goto('/login')
  const st = new Stability(page, (p) => ({
    title: p.getByRole('heading', { level: 1 }),
    form: p.locator('form'),
    submit: p.getByRole('button', { name: 'Sign in' }),
    footer: p.getByRole('link', { name: 'Get started' }),
  }))
  await st.snap('empty form')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Company handle is required')).toBeVisible()
  await st.snap('field errors')
  await page.getByRole('textbox', { name: 'Company handle' }).fill(uid('nobody'))
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('wrong-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.locator('[data-sonner-toast]').first()).toBeVisible()
  await st.snap('failed sign-in toast')
  st.check()
})

stab('onboarding: errors and steps 1-3 keep the title, step bar and buttons in place', async ({ page }) => {
  await page.goto('/onboarding')
  const st = new Stability(page, (p) => ({
    title: p.getByRole('heading', { level: 1 }),
    steps: p.locator('ul.steps'),
    primary: p.locator('form button[type="submit"]'),
    footer: p.getByRole('link', { name: 'Sign in' }),
  }))
  await st.snap('step 1')
  const cont = page.getByRole('button', { name: 'Continue' })
  await clickUntil(cont, () => expect(page.getByText('Company name is required')).toBeVisible({ timeout: 1_000 }))
  await st.snap('step 1 with errors')
  await page.getByLabel('Company name').fill(`Steady ${uid('onb')}`)
  await clickUntil(cont, () => expect(page.getByText('Step 2 of 3')).toBeVisible({ timeout: 1_000 }))
  await st.snap('step 2')
  await clickUntil(cont, () => expect(page.getByText('Step 3 of 3')).toBeVisible({ timeout: 1_000 }))
  await st.snap('step 3')
  st.check()
})

stab('admin login: field errors and wrong credentials move nothing', async ({ page, guard }) => {
  guard.allow(401, /^\/api\/admin\/login$/)
  await page.goto('/admin/login')
  const st = new Stability(page, (p) => ({
    panel: p.locator('.panel').first(),
    submit: p.getByRole('button', { name: 'Sign in' }),
  }))
  await st.snap('empty form')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Enter your username')).toBeVisible()
  await st.snap('field errors')
  await page.getByRole('textbox', { name: 'Username' }).fill(uid('nobody'))
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('wrong-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Incorrect admin credentials.')
  await st.snap('wrong credentials')
  st.check()
})

// ---------------------------------------------------------------------------------------------
// Admin console states.

async function openAdmin(page: Page, request: APIRequestContext, url: string) {
  await signInAdmin(page, await adminToken(request))
  await page.goto(url)
  await settle(page)
}

stab('admin companies: one match and no match keep the list height', async ({ page, request }) => {
  const s = await seed(request)
  await openAdmin(page, request, '/admin/companies')
  const st = new Stability(page, T.adminCompanies)
  await st.snap('all companies')
  const search = page.getByRole('searchbox', { name: 'Search companies' })
  await search.fill(s.small.slug)
  await expect(page.getByText(`@${s.small.slug}`).locator('visible=true')).toHaveCount(1)
  await st.snap('1 match')
  await search.fill('zz-no-such-company')
  await expect(page.getByText('No matches').locator('visible=true')).toBeVisible()
  await st.snap('no match')
  st.check()
})

stab('admin company detail: a busy and an empty company get the same frame; overlays do not push', async ({ page, request }) => {
  const s = await seed(request)
  await openAdmin(page, request, `/admin/companies/${s.big.id}`)
  const st = new Stability(page, T.adminCompany)
  await st.snap('40 sales')
  await page.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await st.snap('edit drawer open')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('dialog').or(page.locator('.modal-box')).first()).toBeVisible()
  await st.snap('delete dialog open')
  await page.keyboard.press('Escape')
  await page.goto(`/admin/companies/${s.empty.id}`)
  await settle(page)
  await st.snap('empty company')
  st.check()
})

stab('admin activity: filtering by company keeps the list and pager', async ({ page, request }) => {
  const s = await seed(request)
  await openAdmin(page, request, '/admin/activity')
  const st = new Stability(page, T.adminList)
  // Rule 1: the pager is always rendered, even with a single (or empty) page.
  await expect.soft(next(page), 'pager is always rendered').toBeVisible()
  await st.snap('all companies')
  await page.getByRole('button', { name: 'Company', exact: true }).click()
  await page.getByRole('option', { name: new RegExp(`^${s.big.name}`) }).click()
  await settle(page)
  await st.snap('one company')
  st.check()
})
