import type { Page } from '@playwright/test'
import { addCustomer, addSale, createCompany, signInCompany } from './support/api'
import { expect, test } from './support/fixtures'

async function companyWithManySales(request: import('@playwright/test').APIRequestContext, count: number) {
  const co = await createCompany(request)
  const c = await addCustomer(request, co.token, 'Long Page Buyer')
  for (let i = 0; i < count; i++) await addSale(request, co.token, { customerId: c.id, amount: 1000 + i, amountPaid: 0 })
  return co
}

const backgrounds = (page: Page) =>
  page.evaluate(() => ({
    html: getComputedStyle(document.documentElement).backgroundColor,
    body: getComputedStyle(document.body).backgroundColor,
    theme: document.documentElement.dataset.theme,
  }))

test('the page canvas matches the body when scrolled past one screen, in light and dark', async ({ page, request, guard }) => {
  guard.expectedTheme = null // this test switches theme itself
  const co = await companyWithManySales(request, 12)
  await signInCompany(page, co.token)
  await page.goto('/sales')
  await expect(page.getByText('12 records in view')).toBeVisible()

  const seen: string[] = []
  for (let pass = 0; pass < 2; pass++) {
    // Content must be taller than the viewport for the second "band" to exist at all.
    const tall = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
    expect(tall).toBeGreaterThan(50)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect.poll(() => page.evaluate(() => Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight)).toBe(true)

    const bg = await backgrounds(page)
    expect(bg.body).not.toBe('rgba(0, 0, 0, 0)')
    expect(bg.html, `html vs body background in ${bg.theme}`).toBe(bg.body)
    seen.push(`${bg.theme}:${bg.body}`)

    // Switch theme with the real control and check again.
    const isDark = bg.theme === 'dark'
    await page.locator('aside').getByRole('button', { name: isDark ? 'Light mode' : 'Dark mode' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', isDark ? 'light' : 'dark')
  }
  // Both themes were really checked, and they differ.
  expect(new Set(seen.map((s) => s.split(':')[0]))).toEqual(new Set(['light', 'dark']))
  expect(new Set(seen.map((s) => s.split(':')[1])).size).toBe(2)
})
