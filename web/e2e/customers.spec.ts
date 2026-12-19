import type { Page } from '@playwright/test'
import { addCustomer, addSale, createCompany, signInCompany, today } from './support/api'
import { expect, expectToast, test, tile } from './support/fixtures'

const year = new Date().getFullYear()

const listPanel = (page: Page) => page.locator('.panel').filter({ has: page.getByPlaceholder('Search name or tax ID…') })
const detailHeading = (page: Page) => page.getByRole('heading', { level: 2 }).first()

async function addViaForm(page: Page, c: { name: string; taxId?: string; city?: string }) {
  await page.getByRole('button', { name: 'New customer' }).click()
  const sheet = page.getByRole('dialog', { name: 'New customer' })
  await sheet.getByRole('textbox', { name: 'Name', exact: true }).fill(c.name)
  if (c.taxId) await sheet.getByRole('textbox', { name: 'NTN #' }).fill(c.taxId)
  if (c.city) await sheet.getByRole('textbox', { name: 'City' }).fill(c.city)
  await sheet.getByRole('button', { name: 'Add customer' }).click()
  await expectToast(page, 'Customer added')
  await expect(sheet).toBeHidden()
}

test('create, search, edit and view a customer', async ({ page, request }) => {
  const co = await createCompany(request)
  await signInCompany(page, co.token)
  await page.goto('/customers')
  await expect(page.getByText('No customers yet')).toBeVisible()

  await addViaForm(page, { name: 'Zee Mart', taxId: '1234567-8', city: 'Lahore' })
  await addViaForm(page, { name: 'Bilal Stores', city: 'Karachi' })
  await expect(page.getByText('2 on file')).toBeVisible()

  // Search narrows the list (by name and by tax ID).
  const search = page.getByPlaceholder('Search name or tax ID…')
  await search.fill('bilal')
  await expect(listPanel(page).getByRole('button', { name: /Bilal Stores/ })).toBeVisible()
  await expect(listPanel(page).getByRole('button', { name: /Zee Mart/ })).toHaveCount(0)
  await search.fill('1234567')
  await expect(listPanel(page).getByRole('button', { name: /Zee Mart/ })).toBeVisible()
  await expect(listPanel(page).getByRole('button', { name: /Bilal Stores/ })).toHaveCount(0)
  await search.fill('')

  // Detail.
  await listPanel(page).getByRole('button', { name: /Zee Mart/ }).click()
  await expect(detailHeading(page)).toHaveText('Zee Mart')
  await expect(page.getByText('NTN # 1234567-8 · Lahore').filter({ visible: true })).toBeVisible()

  // Edit.
  await page.getByRole('button', { name: 'Edit' }).click()
  const sheet = page.getByRole('dialog', { name: 'Edit customer' })
  await sheet.getByRole('textbox', { name: 'Name', exact: true }).fill('Zee Mart Gulberg')
  await sheet.getByRole('button', { name: 'Save changes' }).click()
  await expectToast(page, 'Customer updated')
  await expect(detailHeading(page)).toHaveText('Zee Mart Gulberg')
  await expect(listPanel(page).getByRole('button', { name: /Zee Mart Gulberg/ })).toBeVisible()
})

test('customer detail shows its sales for the year', async ({ page, request }) => {
  const co = await createCompany(request)
  const c = await addCustomer(request, co.token, 'Detail Traders', { taxId: '555' })
  const sale = await addSale(request, co.token, { customerId: c.id, amount: 5000, amountPaid: 2000, date: today() })
  await signInCompany(page, co.token)

  await page.goto(`/customers/${c.id}`)
  await expect(detailHeading(page)).toHaveText('Detail Traders')
  await expect(tile(page, `${year} total`)).toContainText('Rs 5,000')
  await expect(tile(page, `${year} sales`)).toContainText('1')
  const row = page.getByRole('row').filter({ hasText: sale.invoiceNumber })
  await expect(row).toContainText('Rs 5,000')
  await expect(row).toContainText('Partial')
})

test('deleting the only matching customer clears the detail panel', async ({ page, request }) => {
  const co = await createCompany(request)
  await addCustomer(request, co.token, 'Keep Co')
  await signInCompany(page, co.token)
  await page.goto('/customers')
  await addViaForm(page, { name: 'Delete Me Ltd' })

  await page.getByPlaceholder('Search name or tax ID…').fill('delete me')
  await listPanel(page).getByRole('button', { name: /Delete Me Ltd/ }).click()
  await expect(detailHeading(page)).toHaveText('Delete Me Ltd')

  await page.getByRole('button', { name: 'Delete customer' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expectToast(page, 'Customer deleted')

  await expect(page.getByText('No customer selected')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Delete Me Ltd' })).toHaveCount(0)
  for (const name of ['Edit', 'Delete customer', 'New sale']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  }
})

test('deleting a customer from a longer list moves the panel to its neighbour', async ({ page, request }) => {
  const co = await createCompany(request)
  for (const n of ['Alpha Foods', 'Beta Mart', 'Gamma Co']) await addCustomer(request, co.token, n)
  await signInCompany(page, co.token)
  await page.goto('/customers')

  await listPanel(page).getByRole('button', { name: /Beta Mart/ }).click()
  await expect(detailHeading(page)).toHaveText('Beta Mart')
  await page.getByRole('button', { name: 'Delete customer' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expectToast(page, 'Customer deleted')

  // The next customer in the list takes its place (the previous one when it was last).
  await expect(detailHeading(page)).toHaveText('Gamma Co')
  await expect(listPanel(page).getByRole('button', { name: /Beta Mart/ })).toHaveCount(0)
  await expect(page.getByText('2 on file')).toBeVisible()
})

test('phone: add a customer, open its detail, delete it @phone', async ({ page, request }) => {
  const co = await createCompany(request)
  await addCustomer(request, co.token, 'Other Shop')
  await signInCompany(page, co.token)
  await page.goto('/')
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Clients' }).click()
  await addViaForm(page, { name: 'Phone Mart', city: 'Multan' })

  // Master -> detail: the list hides while a customer is open.
  await listPanel(page).getByRole('button', { name: /Phone Mart/ }).click()
  await expect(detailHeading(page)).toHaveText('Phone Mart')
  await expect(page.getByPlaceholder('Search name or tax ID…')).toBeHidden()
  await page.getByRole('button', { name: 'All customers' }).click()
  await expect(page.getByPlaceholder('Search name or tax ID…')).toBeVisible()

  await listPanel(page).getByRole('button', { name: /Phone Mart/ }).click()
  await page.getByRole('button', { name: 'Delete customer' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expectToast(page, 'Customer deleted')
  // Back on the list, without the deleted customer.
  await expect(page.getByPlaceholder('Search name or tax ID…')).toBeVisible()
  await expect(listPanel(page).getByRole('button', { name: /Phone Mart/ })).toHaveCount(0)
})
