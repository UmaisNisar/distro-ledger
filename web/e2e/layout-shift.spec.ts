import type { APIRequestContext } from '@playwright/test'
import { addCustomer, addSale, createCompany, signInCompany } from './support/api'
import { expect, test } from './support/fixtures'

// Headless Chromium hides scrollbars by default, which would make a scrollbar-gutter shift
// invisible. Same bundled headless browser, with real (classic) scrollbars.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

async function companyWithManySales(request: APIRequestContext, count: number) {
  const co = await createCompany(request)
  const c = await addCustomer(request, co.token, 'Long Page Buyer')
  for (let i = 0; i < count; i++) await addSale(request, co.token, { customerId: c.id, amount: 1000 + i, amountPaid: 0 })
  return co
}

test('opening and closing a drawer or dialog does not shift the page', async ({ page, request }) => {
  const co = await companyWithManySales(request, 12)
  await signInCompany(page, co.token)
  await page.goto('/sales')
  await expect(page.getByText('12 records in view')).toBeVisible()

  // Positions of content anchored to both edges (document.clientWidth is not usable: it reports
  // the full width while a modal sets overflow:hidden, even though the gutter stays reserved).
  const title = page.getByRole('heading', { name: 'Sales', level: 1 })
  const newSale = page.getByRole('button', { name: 'New sale' })
  const measure = async () => ({ titleX: (await title.boundingBox())!.x, newSaleX: (await newSale.boundingBox())!.x })
  const before = await measure()
  // Real scrollbars are on, so a lost gutter would show up below.
  expect(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(0)

  // Drawer.
  await page.getByRole('row').nth(1).click()
  const sheet = page.getByRole('dialog', { name: /^Edit INV-/ })
  await expect(sheet).toBeVisible()
  expect(await measure()).toEqual(before)

  // Confirm dialog on top of it (DaisyUI locks page scroll while a modal is open).
  await sheet.getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.modal-box')).toBeVisible()
  expect(await measure()).toEqual(before)
  await page.locator('.modal-box').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.modal-box')).toBeHidden()

  await sheet.getByRole('button', { name: 'Close' }).last().click()
  await expect(sheet).toBeHidden()
  expect(await measure()).toEqual(before)
})
