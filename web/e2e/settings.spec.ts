import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { addCustomer, addSale, createCompany, signInCompany } from './support/api'
import { expect, expectToast, test } from './support/fixtures'

const fixture = (name: string) => path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', name)

async function importFile(page: Page, button: string, file: string) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button }).click()
  await (await chooser).setFiles(fixture(file))
}

async function exportFile(page: Page, button: string): Promise<{ name: string; lines: string[] }> {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: button }).click()
  const d = await download
  const text = await readFile(await d.path(), 'utf8')
  // Exports start with a UTF-8 BOM so Excel reads non-ASCII names correctly.
  expect(text.startsWith('\uFEFF'), 'UTF-8 BOM').toBe(true)
  return { name: d.suggestedFilename(), lines: text.slice(1).trim().split(/\r?\n/) }
}

/** The import outcome line in the Data panel (results are shown there, not as toasts). */
const importResult = (page: Page) => page.getByRole('status').filter({ hasText: /imported|Import failed/ })

test('save company profile and accent colour', async ({ page, request }) => {
  const co = await createCompany(request)
  await signInCompany(page, co.token)
  await page.goto('/settings')

  const save = page.getByRole('button', { name: 'Save changes' })
  const primary = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--color-primary').toUpperCase())
  const defaultPrimary = await primary()
  await expect(save).toBeDisabled()
  await expect(page.getByRole('textbox', { name: 'Handle (cannot be changed)' })).toHaveValue(`@${co.slug}`)

  await page.getByRole('textbox', { name: 'Company name' }).fill('Renamed Distributors')
  await page.getByRole('textbox', { name: 'City' }).fill('Faisalabad')
  await page.getByRole('button', { name: '#1D4ED8' }).click()
  // The theme applies a readable variant of the accent (lighter in dark mode), so compare with
  // what was applied on pick rather than the raw hex.
  const picked = await primary()
  expect(picked).not.toBe(defaultPrimary)
  await save.click()
  await expectToast(page, 'Settings saved')
  await expect(page.locator('aside').getByText('Renamed Distributors')).toBeVisible()

  // Persisted on the server and re-applied on the next boot.
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Company name' })).toHaveValue('Renamed Distributors')
  await expect(page.getByRole('textbox', { name: 'City' })).toHaveValue('Faisalabad')
  await expect.poll(primary).toBe(picked)
  const saved = await request.get('/api/settings', { headers: { Authorization: `Bearer ${co.token}` } })
  expect((await saved.json()).themeColor.toUpperCase()).toBe('#1D4ED8')
})

test('import sales and customers from CSV, then export both', async ({ page, request }) => {
  const co = await createCompany(request)
  await addCustomer(request, co.token, 'Already Here')
  await signInCompany(page, co.token)
  await page.goto('/settings')

  await importFile(page, 'Import CSV', 'sales-import.csv')
  await expect(importResult(page)).toHaveText('3 sales imported, 1 skipped.')
  await page.getByText('1 row had issues — show').click()
  await expect(page.getByText("Row 5: invalid amount 'abc'.")).toBeVisible()

  await importFile(page, 'Import customers', 'customers-import.csv')
  await expect(importResult(page)).toHaveText('2 customers imported, 1 skipped.')

  const sales = await exportFile(page, 'Export sales')
  expect(sales.name).toBe('sales.csv')
  expect(sales.lines[0]).toBe('Date,Invoice #,Customer Name,Tax ID,Amount,Amount Paid,Outstanding,Payment Status,Payment Method,Notes')
  expect(sales.lines.slice(1)).toEqual([
    '2025-06-15,INV-2025-0001,Imported Alpha,111-A,1500.00,1500.00,0.00,Paid,Cash,first',
    '2025-06-16,INV-2025-0002,Imported Beta,,2500.00,0.00,2500.00,Unpaid,,',
    '2025-06-17,INV-2025-0003,Imported Alpha,111-A,700.00,700.00,0.00,Paid,Bank,',
  ])

  const customers = await exportFile(page, 'Export customers')
  expect(customers.name).toBe('customers.csv')
  expect(customers.lines[0]).toBe('Customer Name,Tax ID,Other IDs,Phone,Address,City,Total Sales')
  expect(customers.lines.slice(1).map((l) => l.split(',')[0])).toEqual([
    'Already Here', 'Csv Customer One', 'Csv Customer Two', 'Imported Alpha', 'Imported Beta',
  ])
  expect(customers.lines).toContain('Imported Alpha,111-A,,,,,2200.00')

  // Imported customers are usable in the app straight away.
  await page.locator('aside').getByRole('link', { name: 'Customers' }).click()
  await expect(page.getByText('5 on file')).toBeVisible()
})

test('sales import works when two customers share a name', async ({ page, request }) => {
  const co = await createCompany(request)
  // Customer names are not unique (two branches, a typo'd duplicate); import must cope.
  const first = await addCustomer(request, co.token, 'Twin Shop')
  await addCustomer(request, co.token, 'twin shop')
  await addSale(request, co.token, { customerId: first.id, amount: 100, amountPaid: 100 })
  await signInCompany(page, co.token)
  await page.goto('/settings')
  await importFile(page, 'Import CSV', 'sales-import-twins.csv')
  await expect(importResult(page)).toHaveText('1 sale imported.')
})
