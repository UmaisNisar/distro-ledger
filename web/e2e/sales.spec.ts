import type { Locator, Page } from '@playwright/test'
import { addCustomer, addSale, createCompany, signInCompany } from './support/api'
import { expect, expectToast, pickCustomer, test, tile } from './support/fixtures'

const year = new Date().getFullYear()
const inv = (n: number) => `INV-${year}-${String(n).padStart(4, '0')}`
const sidebar = (page: Page) => page.locator('aside')

async function recordSale(page: Page, s: { customer: string; amount: number; received?: number; status: string }) {
  await page.getByRole('button', { name: 'New sale' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Record a sale' })
  await pickCustomer(sheet, s.customer)
  await sheet.getByRole('spinbutton', { name: 'Total amount' }).fill(String(s.amount))
  // "Received" mirrors the total until edited, so leaving it alone records a paid sale.
  if (s.received !== undefined) await sheet.getByRole('spinbutton', { name: 'Received' }).fill(String(s.received))
  await expect(sheet.getByText(s.status, { exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: 'Add sale' }).click()
  await expectToast(page, 'Sale added')
  await expect(sheet).toBeHidden()
}

const saleRow = (page: Page, invoice: string): Locator => page.getByRole('row').filter({ hasText: invoice })

test('paid, unpaid and partial sales get sequential invoices and flow into every total', async ({ page, request }) => {
  const co = await createCompany(request)
  await addCustomer(request, co.token, 'Ahmed Traders')
  await addCustomer(request, co.token, 'Bashir Sons')
  await signInCompany(page, co.token)

  // Load the dashboard and a customer's detail first, so stale caches would show up later.
  await page.goto('/')
  await expect(tile(page, 'This month')).toContainText('Rs 0')
  await sidebar(page).getByRole('link', { name: 'Customers' }).click()
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Ahmed Traders')
  await expect(tile(page, `${year} total`)).toContainText('Rs 0')

  await sidebar(page).getByRole('link', { name: 'Sales' }).click()
  await recordSale(page, { customer: 'Ahmed Traders', amount: 5000, status: 'Paid' })
  await recordSale(page, { customer: 'Bashir Sons', amount: 7000, received: 0, status: 'Unpaid' })
  await recordSale(page, { customer: 'Ahmed Traders', amount: 9000, received: 4000, status: 'Partial' })

  await expect(page.getByText('3 records in view')).toBeVisible()
  await expect(saleRow(page, inv(1))).toContainText('Ahmed Traders')
  await expect(saleRow(page, inv(1))).toContainText('Paid')
  await expect(saleRow(page, inv(2))).toContainText('Bashir Sons')
  await expect(saleRow(page, inv(2))).toContainText('Unpaid')
  await expect(saleRow(page, inv(3))).toContainText('Partial')
  await expect(saleRow(page, inv(3))).toContainText('Rs 5,000') // outstanding 9,000 - 4,000

  // Status filter.
  await page.getByRole('button', { name: 'Unpaid', exact: true }).click()
  await expect(page.getByText('1 record in view')).toBeVisible()
  await expect(saleRow(page, inv(2))).toBeVisible()
  await page.getByRole('button', { name: 'All', exact: true }).last().click()

  // Dashboard: 5,000 + 7,000 + 9,000 sold; 7,000 + 5,000 outstanding.
  await sidebar(page).getByRole('link', { name: 'Dashboard' }).click()
  await expect(tile(page, 'This month')).toContainText('Rs 21,000')
  await expect(tile(page, 'This month')).toContainText('3 sales')
  await expect(tile(page, 'This year')).toContainText('Rs 21,000')
  await expect(tile(page, 'Outstanding')).toContainText('Rs 12,000')
  await expect(tile(page, 'Customers')).toContainText('2')
  for (const n of [1, 2, 3]) await expect(saleRow(page, inv(n))).toBeVisible()

  // Receivables with aging.
  await sidebar(page).getByRole('link', { name: 'Receivables' }).click()
  await expect(tile(page, 'Total outstanding')).toContainText('Rs 12,000')
  await expect(tile(page, 'Customers owing')).toContainText('2')
  await expect(tile(page, 'Over 90 days')).toContainText('Rs 0')
  const ahmed = page.getByRole('row').filter({ hasText: 'Ahmed Traders' })
  await expect(ahmed).toContainText('1 open')
  await expect(ahmed.getByRole('cell').nth(1)).toHaveText('Rs 5,000') // <=30 days
  await expect(ahmed.getByRole('cell').nth(5)).toHaveText('Rs 5,000') // outstanding
  await expect(page.getByRole('row').filter({ hasText: 'Bashir Sons' }).getByRole('cell').nth(5)).toHaveText('Rs 7,000')

  // The customer detail loaded before the sales must show them now.
  await sidebar(page).getByRole('link', { name: 'Customers' }).click()
  await page.getByRole('button', { name: /Ahmed Traders/ }).click()
  await expect(tile(page, `${year} total`)).toContainText('Rs 14,000')
  await expect(tile(page, `${year} sales`)).toContainText('2')
})

test('edit a sale, open its invoice, delete another', async ({ page, request }) => {
  const co = await createCompany(request)
  const c = await addCustomer(request, co.token, 'Invoice Buyer', { taxId: 'NT-77', address: '12 Mall Road' })
  await addSale(request, co.token, { customerId: c.id, amount: 8000, amountPaid: 0 })
  await addSale(request, co.token, { customerId: c.id, amount: 3000, amountPaid: 3000 })
  await signInCompany(page, co.token)
  await page.goto('/sales')

  // Edit: record full payment.
  await saleRow(page, inv(1)).click()
  let sheet = page.getByRole('dialog', { name: `Edit ${inv(1)}` })
  await expect(sheet.getByText('Unpaid', { exact: true })).toBeVisible()
  await sheet.getByRole('spinbutton', { name: 'Received' }).fill('8000')
  await expect(sheet.getByText('Paid', { exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: 'Save changes' }).click()
  await expectToast(page, 'Sale updated')
  await expect(saleRow(page, inv(1))).toContainText('Paid')

  // Invoice.
  await saleRow(page, inv(1)).click()
  sheet = page.getByRole('dialog', { name: `Edit ${inv(1)}` })
  await sheet.getByRole('button', { name: 'Invoice' }).click()
  await expect(page).toHaveURL(/\/invoice\/[0-9a-f-]+$/)
  await expect(page.getByText('INVOICE', { exact: true })).toBeVisible()
  await expect(page.getByText(inv(1))).toBeVisible()
  await expect(page.getByText('Invoice Buyer')).toBeVisible()
  await expect(page.getByText('NTN #: NT-77')).toBeVisible()
  for (const [label, value] of [['Total', 'Rs 8,000'], ['Paid', 'Rs 8,000'], ['Balance due', 'Rs 0']]) {
    await expect(page.locator('div.flex.justify-between').filter({ hasText: label }).first()).toContainText(value)
  }
  await expect(page.getByRole('button', { name: /Print/ })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  // Filters live in the URL now (e.g. /sales?year=2026&month=12).
  await expect(page).toHaveURL(/\/sales(\?|$)/)

  // Delete.
  await saleRow(page, inv(2)).click()
  sheet = page.getByRole('dialog', { name: `Edit ${inv(2)}` })
  await sheet.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText(`${inv(2)} will be permanently removed.`)).toBeVisible()
  await page.locator('.modal-box').getByRole('button', { name: 'Delete' }).click()
  await expectToast(page, 'Sale deleted')
  await expect(saleRow(page, inv(2))).toHaveCount(0)
  await expect(page.getByText('1 record in view')).toBeVisible()
})

test.describe('default sale date', () => {
  // 21:30 on 19 Dec in Toronto is already 20 Dec in UTC.
  test.use({ timezoneId: 'America/Toronto' })

  test('a new sale defaults to the local calendar day, not the UTC one', async ({ page, request }) => {
    const co = await createCompany(request)
    await addCustomer(request, co.token, 'Late Shift Mart')
    await page.clock.setFixedTime(new Date('2026-12-20T02:30:00Z'))
    await signInCompany(page, co.token)
    await page.goto('/')
    await expect(page.getByText('As of 19 Dec 2026')).toBeVisible()
    // A company without sales shows a second New sale button in its getting-started panel.
    await page.getByRole('button', { name: 'New sale' }).first().click()
    await expect(page.getByRole('dialog', { name: 'Record a sale' }).getByLabel('Date')).toHaveText('19 Dec 2026')
  })
})

test('phone: record and reopen a sale from card rows @phone', async ({ page, request }) => {
  const co = await createCompany(request)
  await addCustomer(request, co.token, 'Mobile Kiryana')
  await signInCompany(page, co.token)
  await page.goto('/')
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Sales' }).click()
  await recordSale(page, { customer: 'Mobile Kiryana', amount: 2500, received: 1000, status: 'Partial' })

  const card = page.getByRole('button', { name: new RegExp(`Mobile Kiryana.*${inv(1)}`) })
  await expect(card).toContainText('Rs 2,500')
  await expect(card).toContainText('Partial')
  await card.click()
  await expect(page.getByRole('dialog', { name: `Edit ${inv(1)}` })).toBeVisible()

  await page.getByRole('dialog', { name: `Edit ${inv(1)}` }).getByRole('button', { name: 'Close' }).last().click()
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Owed' }).click()
  await expect(tile(page, 'Total outstanding')).toContainText('Rs 1,500')
})
