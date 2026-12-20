import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'sonner'
import { App } from './App'
import { AdminProvider } from './auth/AdminContext'
import { AuthProvider } from './auth/AuthContext'
import { ConfirmProvider } from './components/ConfirmProvider'
import { WakingIndicator } from './components/WakingIndicator'
import { ThemeModeProvider, useThemeMode } from './theme/ThemeModeProvider'
import { initTheme } from './theme/theme'
// Self-hosted fonts (latin only for Plex), served from our own origin with the app, not Google.
import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import '@fontsource/ibm-plex-sans/latin-600.css'
import '@fontsource/ibm-plex-sans/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import '@fontsource-variable/bricolage-grotesque/opsz.css'
import './index.css'

initTheme()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 },
  },
})

// Toasts must not cover drawer/modal chrome. Desktop (sidebar layout, >= lg):
// bottom-left, clear of the right-side Sheet's title, close button and footer
// actions. Phone/tablet (bottom tab bar): top-center.
const DESKTOP_QUERY = '(min-width: 1024px)'
function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
const isDesktop = () => window.matchMedia(DESKTOP_QUERY).matches

function AppToaster() {
  const { mode } = useThemeMode()
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop)
  return (
    <Toaster
      theme={mode}
      position={desktop ? 'bottom-left' : 'top-center'}
      richColors
      closeButton
      toastOptions={{ style: { fontFamily: 'var(--font-app)' } }}
    />
  )
}

// The web fonts arrive after first paint and have different metrics from the system
// fallback, so text that swaps in later changes line heights and moves every box below it. Wait for
// them before the first render — at most FONT_WAIT_MS, after which the fallback is used and the swap
// happens late (slow network) rather than never showing the app.
const FONT_WAIT_MS = 1500
const FONTS = [
  '400 1em "IBM Plex Sans"',
  '500 1em "IBM Plex Sans"',
  '600 1em "IBM Plex Sans"',
  '700 1em "IBM Plex Sans"',
  '700 1em "Bricolage Grotesque Variable"',
  '400 1em "IBM Plex Mono"',
  '500 1em "IBM Plex Mono"',
]
const fontsReady = Promise.race([
  Promise.all(FONTS.map((f) => document.fonts.load(f))).catch(() => undefined),
  new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS)),
])

void fontsReady.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeModeProvider>
        <BrowserRouter>
          <AdminProvider>
            <AuthProvider>
              <ConfirmProvider>
                <App />
              </ConfirmProvider>
              <WakingIndicator />
              <AppToaster />
            </AuthProvider>
          </AdminProvider>
        </BrowserRouter>
      </ThemeModeProvider>
    </QueryClientProvider>
  </StrictMode>,
))
