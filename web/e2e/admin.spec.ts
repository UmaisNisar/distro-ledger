import type { Page } from '@playwright/test'
import {
  addCustomer,
  addSale,
  adminGet,
  adminToken,
  createCompany,
  signInAdmin,
  signInCompany,
  uid,
  type SeededCompany,
} from './support/api'
import { ADMIN_PASSWORD, ADMIN_USERNAME } from './support/env'
import { escapeRegExp, expect, expectToast, test, tile } from './support/fixtures'

const modal = (page: Page) => page.locator('.modal-box')

async function adminLogin(page: Page, username: string, password: string) {
  await page.goto('/admin/login')
  await page.getByRole('textbox', { name: 'Username' }).fill(username)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

async function companyLogin(page: Page, slug: string, password: string) {
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Company handle' }).fill(slug)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Signed-in admin on the company's detail page. */
async function openCompany(page: Page, request: import('@playwright/test').APIRequestContext, co: SeededCompany) {
  await signInAdmin(page, await adminToken(request))
  await page.goto(`/admin/companies/${co.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(co.name)
}

test('admin sign-in: wrong credentials, then the configured admin', async ({ page, guard }) => {
  guard.allow(401, /^\/api\/admin\/login$/)
  // A throwaway username, so repeated runs never lock out the real admin account.
  await adminLogin(page, uid('nobody'), 'wrong-password')
  await expect(page.getByRole('alert')).toHaveText('Incorrect admin credentials.')
  await expect(page).toHaveURL('/admin/login')

  await adminLogin(page, ADMIN_USERNAME, ADMIN_PASSWORD)
  await expect(page).toHaveURL('/admin')
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
  await expect(page.getByText(`Signed in as ${ADMIN_USERNAME}`)).toBeVisible()

  // The configured admin's password lives in server settings, so Account explains that.
  await page.locator('aside').getByRole('link', { name: 'Account' }).click()
  await expect(page.getByText('You are signed in as the admin configured on the server.')).toBeVisible()
  // The activity feed is DB-trigger based, so it is empty in InMemory mode.
  await page.locator('aside').getByRole('link', { name: 'Activity' }).click()
  await expect(page.getByText('No activity').locator('visible=true')).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/admin/login')
})

test('overview tiles show the platform totals', async ({ page, request }) => {
  const co = await createCompany(request)
  const c = await addCustomer(request, co.token, 'Overview Customer')
  await addSale(request, co.token, { customerId: c.id, amount: 1000, amountPaid: 0 })
  const token = await adminToken(request)
  await signInAdmin(page, token)
  await page.goto('/admin')
  await expect(tile(page, 'Companies')).toBeVisible()

  const s = await adminGet<{ companies: number; activeCompanies: number; suspendedCompanies: number; customers: number; sales: number }>(
    request, token, '/api/admin/stats')
  const n = (v: number) => v.toLocaleString('en-US')
  await expect(tile(page, 'Companies')).toContainText(n(s.companies))
  await expect(tile(page, 'Companies')).toContainText(`${n(s.activeCompanies)} active`)
  await expect(tile(page, 'Suspended')).toContainText(n(s.suspendedCompanies))
  await expect(tile(page, 'Customers')).toContainText(n(s.customers))
  await expect(tile(page, 'Sales')).toContainText(n(s.sales))
  await expect(page.getByRole('heading', { name: 'Top companies' })).toBeVisible()
})

test('create a company; it signs in with the generated password', async ({ page, request, freshPage }) => {
  const slug = uid('made')
  await signInAdmin(page, await adminToken(request))
  await page.goto('/admin/companies')
  await page.getByRole('button', { name: 'New company' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'New company' })
  await sheet.getByRole('textbox', { name: 'Company name' }).fill(`Made ${slug}`)
  await sheet.getByRole('textbox', { name: 'Handle (used to sign in)' }).fill(slug)
  await sheet.getByRole('button', { name: 'Create company' }).click()
  await expectToast(page, `Made ${slug} created`)

  const creds = page.getByRole('dialog', { name: 'Company credentials' })
  await expect(creds.getByRole('textbox', { name: 'Company handle' })).toHaveValue(slug)
  const password = await creds.getByRole('textbox', { name: 'Password' }).inputValue()
  expect(password.length).toBeGreaterThanOrEqual(8)
  await creds.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('searchbox', { name: 'Search companies' }).fill(slug)
  await expect(page.getByRole('row').filter({ hasText: `@${slug}` })).toContainText('Never')

  const company = await freshPage()
  await companyLogin(company, slug, password)
  await expect(company).toHaveURL('/')
})

test('companies: search, open detail, edit with a taken handle then a valid change', async ({ page, request, guard }) => {
  const co = await createCompany(request)
  const other = await createCompany(request)
  const c = await addCustomer(request, co.token, 'Detail Customer')
  const sale = await addSale(request, co.token, { customerId: c.id, amount: 4000, amountPaid: 1000 })
  await signInAdmin(page, await adminToken(request))
  await page.goto('/admin/companies')

  await page.getByRole('searchbox', { name: 'Search companies' }).fill(co.slug)
  const rows = page.getByRole('row').filter({ hasText: `@${co.slug}` })
  await expect(rows).toHaveCount(1)
  await expect(page.getByRole('row')).toHaveCount(2) // header + the match
  await rows.getByRole('link', { name: co.name }).click()

  await expect(page).toHaveURL(`/admin/companies/${co.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(co.name)
  await expect(tile(page, 'Sales total')).toContainText('Rs 4,000')
  await expect(tile(page, 'Outstanding')).toContainText('Rs 3,000')
  await expect(tile(page, 'Customers')).toContainText('1')
  await expect(page.getByRole('row').filter({ hasText: sale.invoiceNumber })).toContainText('Detail Customer')

  // Taken handle: field error, sheet stays open.
  guard.allow(409, /^\/api\/admin\/companies\/[0-9a-f-]+$/)
  await page.getByRole('button', { name: 'Edit' }).click()
  const sheet = page.getByRole('dialog', { name: `Edit ${co.name}` })
  await sheet.getByRole('textbox', { name: 'Handle (used to sign in)' }).fill(other.slug)
  await sheet.getByRole('button', { name: 'Save changes' }).click()
  await expect(sheet.getByText('That company handle is already taken.')).toBeVisible()

  await sheet.getByRole('textbox', { name: 'Handle (used to sign in)' }).fill(co.slug)
  await sheet.getByRole('textbox', { name: 'Company name' }).fill(`${co.name} Edited`)
  await sheet.getByRole('textbox', { name: 'City' }).fill('Quetta')
  await sheet.getByRole('button', { name: 'Save changes' }).click()
  await expectToast(page, 'Company updated')
  await expect(sheet).toBeHidden()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${co.name} Edited`)
  await expect(page.locator('dd').filter({ hasText: 'Quetta' })).toBeVisible()
})

test('reset password: the company signs in with the new one in a fresh browser', async ({ page, request, freshPage, guard }) => {
  const co = await createCompany(request)
  await openCompany(page, request, co)

  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Reset password' })
  await sheet.getByRole('textbox', { name: 'New password (optional)' }).fill('fresh-pass-99')
  await sheet.getByRole('button', { name: 'Reset password' }).click()
  await expectToast(page, 'Password reset')
  const creds = page.getByRole('dialog', { name: 'Company credentials' })
  await expect(creds.getByRole('textbox', { name: 'Company handle' })).toHaveValue(co.slug)
  await expect(creds.getByRole('textbox', { name: 'Password' })).toHaveValue('fresh-pass-99')
  await creds.getByRole('button', { name: 'Done' }).click()

  const company = await freshPage()
  guard.allow(401, /^\/api\/auth\/login$/)
  await companyLogin(company, co.slug, co.password)
  await expectToast(company, 'Incorrect company handle or password.')
  await companyLogin(company, co.slug, 'fresh-pass-99')
  await expect(company).toHaveURL('/')
  await expect(company.getByText(`@${co.slug}`)).toBeVisible()
})

test('suspend ends open sessions and blocks sign-in; unsuspend restores sign-in', async ({ page, request, freshPage, guard }) => {
  const co = await createCompany(request)
  const company = await freshPage()
  await signInCompany(company, co.token)
  await company.goto('/')
  await expect(company.getByRole('heading', { name: /Sales overview/ })).toBeVisible()

  await openCompany(page, request, co)
  await page.getByRole('button', { name: 'Suspend', exact: true }).click()
  await modal(page).getByRole('button', { name: 'Suspend' }).click()
  await expectToast(page, `${co.name} suspended`)
  await expect(page.locator('header').getByText('Suspended')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open', exact: true })).toBeDisabled()

  // The open session ends on its next request: back to sign-in, with the reason shown there...
  guard.allow(403, /^\/api\//)
  await company.locator('aside').getByRole('link', { name: 'Sales' }).click()
  await expect(company).toHaveURL('/login')
  await expectToast(company, 'This account is suspended. Contact support.')
  // ...and signing in again is refused while suspended.
  await companyLogin(company, co.slug, co.password)
  await expectToast(company, 'This account is suspended. Contact support.')
  await expect(company).toHaveURL('/login')

  await page.getByRole('button', { name: 'Unsuspend', exact: true }).click()
  await modal(page).getByRole('button', { name: 'Unsuspend' }).click()
  await expectToast(page, `${co.name} is active again`)
  await expect(page.locator('header').getByText('Active')).toBeVisible()

  // The ended session does not come back by itself...
  await company.goto('/sales')
  await expect(company).toHaveURL('/login')
  // ...but signing in works again, in that tab and in a new browser.
  await companyLogin(company, co.slug, co.password)
  await expect(company).toHaveURL('/')
  const again = await freshPage()
  await companyLogin(again, co.slug, co.password)
  await expect(again).toHaveURL('/')
})

test('open as company: banner, company data, return to admin', async ({ page, request }) => {
  const co = await createCompany(request)
  const c = await addCustomer(request, co.token, 'Impersonated Customer')
  await addSale(request, co.token, { customerId: c.id, amount: 6500, amountPaid: 6500 })
  await openCompany(page, request, co)

  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page).toHaveURL('/')
  // Compact banner: "Admin view · <company>" with a Return button (fits a phone).
  const banner = page.getByRole('status').filter({ hasText: 'Admin view' })
  await expect(banner).toContainText(co.name)
  await expect(tile(page, 'This month')).toContainText('Rs 6,500')
  await page.locator('aside').getByRole('link', { name: 'Customers' }).click()
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Impersonated Customer')
  await expect(banner).toBeVisible()

  await banner.getByRole('button', { name: 'Return to admin panel' }).click()
  await expect(page).toHaveURL(`/admin/companies/${co.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(co.name)
  await expect(page.getByRole('status').filter({ hasText: 'Admin view' })).toHaveCount(0)
})

test('copy customers from another company; sales stay behind', async ({ page, request }) => {
  const source = await createCompany(request)
  for (const n of ['Copy One', 'Copy Two', 'Shared Name']) {
    const c = await addCustomer(request, source.token, n)
    await addSale(request, source.token, { customerId: c.id, amount: 1000, amountPaid: 0 })
  }
  const target = await createCompany(request)
  await addCustomer(request, target.token, 'shared name') // same name, different case: skipped
  await openCompany(page, request, target)
  await expect(tile(page, 'Customers')).toContainText('1')

  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Copy customers' })
  await sheet.getByRole('button', { name: 'Copy from' }).click()
  await page.getByRole('option', { name: new RegExp(escapeRegExp(source.name)) }).click()
  await expect(sheet.getByText(`Customers from ${source.name} will be added here.`)).toBeVisible()
  await sheet.getByRole('button', { name: 'Copy customers' }).click()
  await expectToast(page, 'Copied 2 customers, skipped 1 (already existed)')

  await expect(tile(page, 'Customers')).toContainText('3')
  await expect(tile(page, 'Sales')).toContainText('0')
  await expect(tile(page, 'Sales total')).toContainText('Rs 0')
})

test('add an admin; they can sign in with the generated password', async ({ page, request, freshPage }) => {
  const username = uid('ops')
  await signInAdmin(page, await adminToken(request))
  await page.goto('/admin/admins')
  await page.getByRole('button', { name: 'Add admin' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Add admin' })
  await sheet.getByRole('textbox', { name: 'Username' }).fill(username)
  await sheet.getByRole('button', { name: 'Add admin' }).click()
  await expectToast(page, `${username} added`)

  const creds = page.getByRole('dialog', { name: 'Admin credentials' })
  await expect(creds.getByRole('textbox', { name: 'Username' })).toHaveValue(username)
  const password = await creds.getByRole('textbox', { name: 'Password' }).inputValue()
  expect(password.length).toBeGreaterThanOrEqual(10)
  await creds.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('row').filter({ hasText: username })).toContainText('Never')

  const other = await freshPage()
  await adminLogin(other, username, password)
  await expect(other).toHaveURL('/admin')
  await other.locator('aside').getByRole('link', { name: 'Account' }).click()
  await expect(other.getByRole('heading', { name: username, level: 1 })).toBeVisible()

  // A database admin manages their own password.
  await other.getByRole('textbox', { name: 'Current password' }).fill(password)
  await other.getByRole('textbox', { name: 'New password', exact: true }).fill('rotated-admin-pass-1')
  await other.getByRole('textbox', { name: 'Repeat new password' }).fill('rotated-admin-pass-1')
  await other.getByRole('button', { name: 'Change password' }).click()
  await expectToast(other, 'Password changed')
  const third = await freshPage()
  await adminLogin(third, username, 'rotated-admin-pass-1')
  await expect(third).toHaveURL('/admin')
})

test('delete a company only after typing its handle', async ({ page, request }) => {
  const co = await createCompany(request)
  const c = await addCustomer(request, co.token, 'Doomed Customer')
  await addSale(request, co.token, { customerId: c.id, amount: 300, amountPaid: 0 })
  await openCompany(page, request, co)

  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = page.getByRole('alertdialog', { name: `Delete ${co.name}?` })
  const confirm = dialog.getByRole('button', { name: 'Delete company' })
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('textbox').fill(co.slug.slice(0, -1))
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('textbox').fill(co.slug)
  await confirm.click()

  await expectToast(page, `${co.name} deleted`)
  await expect(page).toHaveURL('/admin/companies')
  await page.getByRole('searchbox', { name: 'Search companies' }).fill(co.slug)
  await expect(page.getByText('No matches').locator('visible=true')).toBeVisible()
})

test('phone: find a company and reach its actions @phone', async ({ page, request }) => {
  const co = await createCompany(request)
  await signInAdmin(page, await adminToken(request))
  await page.goto('/admin')
  const tabs = page.getByRole('navigation', { name: 'Admin' }).filter({ visible: true })
  await expect(tabs.getByRole('link')).toHaveCount(5)
  await tabs.getByRole('link', { name: 'Companies' }).click()

  await page.getByRole('searchbox', { name: 'Search companies' }).fill(co.slug)
  await page.getByRole('button', { name: new RegExp(escapeRegExp(co.name)) }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(co.name)
  for (const name of ['Open', 'Reset', 'Copy', 'Suspend', 'Delete']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
})
