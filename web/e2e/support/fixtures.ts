import { test as base, expect, type Locator, type Page } from '@playwright/test'

type Allowance = { status: number; url: RegExp }

/**
 * Collects console errors, uncaught page errors and failed app requests (4xx/5xx) for every page
 * it watches. A test that triggers an error on purpose declares it with `allow()`; anything else
 * fails the test when it finishes.
 */
export class ErrorGuard {
  private allowances: Allowance[] = []
  readonly problems: string[] = []

  /** Theme every loaded document must render in; null for tests that switch theme on purpose. */
  expectedTheme: 'light' | 'dark' | null = null
  private readonly themes: string[] = []

  constructor(readonly origin: string) {}

  /** Problems plus any page that loaded in the wrong theme. */
  report(): string[] {
    const wrong = this.expectedTheme ? this.themes.filter((t) => !t.startsWith(`${this.expectedTheme} `)) : []
    return [...this.problems, ...wrong.map((t) => `rendered in the wrong theme: ${t}`)]
  }

  /** Expect `status` responses from URLs matching `url` (e.g. a deliberate wrong password). */
  allow(status: number, url: RegExp) {
    this.allowances.push({ status, url })
  }

  watch(page: Page) {
    page.on('response', (r) => {
      if (r.status() < 400 || !r.url().startsWith(this.origin)) return
      const path = r.url().slice(this.origin.length)
      if (this.allowances.some((a) => a.status === r.status() && a.url.test(path))) return
      this.problems.push(`HTTP ${r.status()} ${r.request().method()} ${path}`)
    })
    page.on('requestfailed', (req) => {
      const err = req.failure()?.errorText ?? ''
      // Full-page navigations (impersonation, Return to admin) cancel in-flight requests.
      if (err.includes('ERR_ABORTED') || !req.url().startsWith(this.origin)) return
      this.problems.push(`request failed ${req.method()} ${req.url()}: ${err}`)
    })
    page.on('console', (m) => {
      // Failed loads are reported by the response listener above, with allowances applied.
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) {
        this.problems.push(`console.error: ${m.text()}`)
      }
    })
    page.on('pageerror', (e) => this.problems.push(`page error: ${e.message}`))
    // Record the theme each app document actually rendered in (data-theme on <html>).
    page.on('load', () => {
      if (!page.url().startsWith(this.origin)) return
      page
        .evaluate(() => `${document.documentElement.dataset.theme} ${location.pathname}`)
        .then((t) => this.themes.push(t))
        .catch(() => {}) // page navigated away or closed meanwhile
    })
  }
}

export const test = base.extend<{ guard: ErrorGuard; freshPage: () => Promise<Page> }>({
  guard: [
    async ({ page, baseURL, colorScheme }, provide) => {
      const guard = new ErrorGuard(new URL(baseURL!).origin)
      guard.expectedTheme = colorScheme === 'dark' ? 'dark' : 'light'
      guard.watch(page)
      await provide(guard)
      if (guard.expectedTheme && !page.isClosed() && page.url().startsWith(guard.origin)) {
        await expect(page.locator('html'), 'final page theme').toHaveAttribute('data-theme', guard.expectedTheme)
      }
      expect(guard.report(), 'unexpected console errors, failed requests or wrong theme').toEqual([])
    },
    { auto: true },
  ],
  // A page in a brand-new browser context (no shared storage), watched by the same guard.
  freshPage: async ({ browser, baseURL, colorScheme, viewport, isMobile, hasTouch, guard }, provide) => {
    const contexts: import('@playwright/test').BrowserContext[] = []
    await provide(async () => {
      const ctx = await browser.newContext({ baseURL, colorScheme, viewport, isMobile, hasTouch })
      contexts.push(ctx)
      const p = await ctx.newPage()
      guard.watch(p)
      return p
    })
    for (const c of contexts) await c.close()
  },
})

export { expect }

/** A toast with this text appears. Several identical toasts may stack, so take the first. */
export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: text }).first()).toBeVisible()
}

/** Pick an option in the searchable customer combobox inside `scope`. */
export async function pickCustomer(scope: Locator, name: string) {
  await scope.getByLabel('Customer').click()
  const menu = scope.locator('div.absolute').filter({ has: scope.page().getByPlaceholder('Type to search…') })
  await menu.getByPlaceholder('Type to search…').fill(name)
  await menu.getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}`) }).click()
}

export function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** A StatTile, found by its exact label. */
export function tile(scope: Page | Locator, label: string) {
  return scope.locator('.panel').filter({ has: scope.locator(`xpath=./span[normalize-space()="${label}"]`) })
}

/**
 * Click until `done` holds. Onboarding ignores a submit that lands within 400 ms of a step change
 * (a double-click guard), which a test can hit; this retries on the real outcome, not a timer.
 */
export async function clickUntil(button: Locator, done: () => Promise<void>) {
  await expect(async () => {
    if (await button.isVisible()) await button.click({ timeout: 1_000 })
    await done()
  }).toPass({ timeout: 15_000 })
}
