// Shared by playwright.config.ts and the specs. The e2e servers use their own ports so
// `reuseExistingServer` never attaches to a developer's API (which may use a real database).
export const API_PORT = 5081
export const WEB_PORT = 5174
export const ADMIN_USERNAME = 'admin'
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-admin-pass-1234'
