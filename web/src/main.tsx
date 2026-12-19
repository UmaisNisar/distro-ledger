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

createRoot(document.getElementById('root')!).render(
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
)
