import { createCompany, uid } from './support/api'
import { clickUntil, expect, expectToast, test } from './support/fixtures'

const year = new Date().getFullYear()

async function onboard(page: import('@playwright/test').Page, name: string, slug: string, password: string) {
  await page.goto('/onboarding')
  await page.getByLabel('Company name').fill(name)
  const handle = page.getByLabel('Company handle (used to sign in)')
  await handle.fill(slug)
  const cont = page.getByRole('button', { name: 'Continue' })
  await clickUntil(cont, () => expect(page.getByText('Step 2 of 3')).toBeVisible({ timeout: 1_000 }))
  await clickUntil(cont, () => expect(page.getByText('Step 3 of 3')).toBeVisible({ timeout: 1_000 }))
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password)
  await page.getByLabel('Confirm password').fill(password)
  await clickUntil(page.getByRole('button', { name: 'Create workspace' }), () => expect(page).toHaveURL('/', { timeout: 2_000 }))
  await expect(page.getByRole('heading', { name: `Sales overview, ${year}` })).toBeVisible()
}

async function login(page: import('@playwright/test').Page, slug: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Company handle').fill(slug)
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('onboard a new company, sign out, sign back in', async ({ page }) => {
  const slug = uid('onb')
  const name = `Onboard ${slug}`
  await onboard(page, name, slug, 'onboard-pass-1')

  // Sidebar identifies the new workspace.
  await expect(page.getByText(`@${slug}`)).toBeVisible()
  await expect(page.getByRole('button', { name: /This month/ })).toContainText('Rs 0')

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/login')

  // Protected routes bounce to login once signed out.
  await page.goto('/sales')
  await expect(page).toHaveURL('/login')

  await login(page, slug, 'onboard-pass-1')
  await expect(page).toHaveURL('/')
  await expect(page.getByText(name).filter({ visible: true })).toBeVisible()
})

test('a taken handle is rejected during onboarding', async ({ page, request, guard }) => {
  const existing = await createCompany(request)
  guard.allow(409, /^\/api\/onboarding$/)
  await page.goto('/onboarding')
  await page.getByLabel('Company name').fill('Someone Else')
  await page.getByLabel('Company handle (used to sign in)').fill(existing.slug)
  await clickUntil(page.getByRole('button', { name: 'Continue' }), () => expect(page.getByText('Step 2 of 3')).toBeVisible({ timeout: 1_000 }))
  await page.getByRole('button', { name: 'Skip — use defaults' }).click()
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('another-pass-1')
  await page.getByLabel('Confirm password').fill('another-pass-1')
  // The server's 409 now lands on the handle field, back on the step that owns it (not a toast).
  const taken = page.getByText('That handle is already taken. Choose another.')
  await clickUntil(page.getByRole('button', { name: 'Create workspace' }), () => expect(taken).toBeVisible({ timeout: 2_000 }))
  await expect(page.getByText('Step 1 of 3')).toBeVisible()
  await expect(page).toHaveURL('/onboarding')
})

test('wrong password shows a clear error and stays on login', async ({ page, request, guard }) => {
  const co = await createCompany(request)
  guard.allow(401, /^\/api\/auth\/login$/)
  await login(page, co.slug, 'not-the-password')
  await expectToast(page, 'Incorrect company handle or password.')
  await expect(page).toHaveURL('/login')
})

test('public pages make no failing API calls', async ({ page }) => {
  // The guard fixture fails this test on any 4xx/5xx, e.g. fetching the company without a token.
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await page.getByRole('link', { name: 'Get started' }).click()
  await expect(page.getByRole('heading', { name: 'Set up your company' })).toBeVisible()
})

test('phone: onboard, sign out and sign back in @phone', async ({ page }) => {
  const slug = uid('onbm')
  await onboard(page, `Phone ${slug}`, slug, 'phone-pass-1')
  // Bottom tab bar is the phone navigation.
  const tabs = page.getByRole('navigation', { name: 'Primary' })
  await expect(tabs).toBeVisible()
  await tabs.getByRole('link', { name: 'Sales' }).click()
  await expect(page.getByRole('heading', { name: 'Sales', level: 1 })).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/login')
  await login(page, slug, 'phone-pass-1')
  await expect(page).toHaveURL('/')
})
