import { defineConfig } from '@playwright/test'
import { ADMIN_PASSWORD, ADMIN_USERNAME, API_PORT, WEB_PORT } from './e2e/support/env'

// End-to-end suite: drives the real UI against the API in zero-dependency InMemory mode.
//
// Own ports (API 5081, web 5174) on purpose: `reuseExistingServer` would otherwise pick up a
// developer's API on 5080, which may be wired to a real Postgres database.

export default defineConfig({
  testDir: './e2e',
  // The InMemory database is shared by every test; tests stay independent by creating their own
  // companies, but one worker keeps the API load and the admin-wide numbers predictable.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // Bundled Chromium, headless. Never set `channel` (system Edge/Chrome) here.
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // The app boots in the OS colour scheme unless a theme was saved, so `colorScheme` drives the
    // same code path a real user hits. The guard fixture checks every loaded page used that theme.
    {
      name: 'desktop',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 }, colorScheme: 'light' },
      grepInvert: /@phone/,
    },
    {
      name: 'desktop-dark',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 }, colorScheme: 'dark' },
      grepInvert: /@phone/,
    },
    {
      name: 'phone',
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'light' },
      grep: /@phone/,
    },
  ],
  webServer: [
    {
      command: `dotnet run --project ../server/DistroLedger.Api --launch-profile http -- --urls http://localhost:${API_PORT}`,
      url: `http://localhost:${API_PORT}/health`,
      reuseExistingServer: true,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        UseInMemoryDb: 'true',
        Admin__Username: ADMIN_USERNAME,
        Admin__Password: ADMIN_PASSWORD,
        // Every test signs in; the default 60 logins/min per IP is meant for real clients.
        RateLimiting__LoginPermitLimit: '1000',
      },
    },
    {
      command: `npm run dev -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: true,
      timeout: 120_000,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
    },
  ],
})
