import { LayoutDashboard, LogOut, Moon, Receipt, Settings, Sun, Users, Wallet } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { endImpersonation } from '../lib/api'
import { getImpersonation } from '../lib/impersonation'
import { ThemeToggle } from '../components/ThemeToggle'
import { useThemeMode } from '../theme/ThemeModeProvider'

const NAV = [
  { to: '/', label: 'Dashboard', short: 'Home', icon: LayoutDashboard, end: true },
  { to: '/sales', label: 'Sales', short: 'Sales', icon: Receipt, end: false },
  { to: '/customers', label: 'Customers', short: 'Clients', icon: Users, end: false },
  { to: '/receivables', label: 'Receivables', short: 'Owed', icon: Wallet, end: false },
  { to: '/settings', label: 'Settings', short: 'Settings', icon: Settings, end: false },
]

export function AppLayout() {
  const { company, logout } = useAuth()
  const { mode, toggle } = useThemeMode()
  const isDark = mode === 'dark'
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Read synchronously so the banner's height is there from the first paint.
  const [impersonation] = useState(getImpersonation)
  // Signing out of an admin "open as" session returns to the admin panel.
  const signOut = impersonation ? endImpersonation : logout
  const initial = company?.name?.[0]?.toUpperCase() ?? '·'

  const sidebar = (
    <aside className="w-64 min-h-full flex flex-col bg-[#16201B] text-[#F5F3EE] [&_.btn]:text-[#F5F3EE]">
      <div className="flex items-center gap-3 px-5 h-16 shrink-0">
        <span className="grid place-items-center w-10 h-10 rounded-xl bg-primary text-primary-content font-extrabold text-lg"
          style={{ fontFamily: 'var(--font-display)' }}>
          {initial}
        </span>
        <div className="flex flex-col leading-tight min-w-0">
          <span className="font-bold truncate" style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>
            {company?.name ?? 'DistroLedger'}
          </span>
          <span className="text-[0.72rem] text-[#B9C3BD] truncate">@{company?.slug ?? 'workspace'}</span>
        </div>
      </div>
      <nav className="flex flex-col gap-1 px-3 py-3 flex-1 overflow-y-auto">
        {NAV.filter((n) => n.to !== '/settings').map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setDrawerOpen(false)}>
            {({ isActive }) => (
              <span
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 ${
                  isActive
                    ? 'bg-white/[0.09] text-white font-semibold'
                    : 'text-[#B9C3BD] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <n.icon size={20} className="shrink-0" />
                <span className="text-[0.95rem]">{n.label}</span>
              </span>
            )}
          </NavLink>
        ))}
      </nav>
      {/* Quick actions (identity already shown in the header above) */}
      <div className="p-3 border-t border-white/10 flex items-center gap-1">
        <NavLink
          to="/settings"
          onClick={() => setDrawerOpen(false)}
          aria-label="Settings"
          data-tip="Settings"
          className={({ isActive }) =>
            `tooltip tooltip-top flex-1 grid place-items-center h-10 rounded-lg transition-colors ${
              isActive ? 'bg-white/[0.09] text-white' : 'text-[#B9C3BD] hover:bg-white/[0.06] hover:text-white'
            }`
          }
        >
          <Settings size={19} />
        </NavLink>
        <button
          onClick={toggle}
          aria-label={isDark ? 'Light mode' : 'Dark mode'}
          data-tip={isDark ? 'Light mode' : 'Dark mode'}
          className="tooltip tooltip-top flex-1 grid place-items-center h-10 rounded-lg text-[#B9C3BD] hover:bg-white/[0.06] hover:text-white transition-colors"
        >
          {isDark ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <button
          onClick={signOut}
          aria-label="Sign out"
          data-tip="Sign out"
          className="tooltip tooltip-top flex-1 grid place-items-center h-10 rounded-lg text-[#B9C3BD] hover:bg-white/[0.06] hover:text-white transition-colors"
        >
          <LogOut size={19} />
        </button>
      </div>
    </aside>
  )

  return (
    <div className="drawer lg:drawer-open">
      <input
        id="nav-drawer"
        type="checkbox"
        className="drawer-toggle"
        checked={drawerOpen}
        onChange={(e) => setDrawerOpen(e.target.checked)}
      />
      <div className="drawer-content flex flex-col min-h-screen">
        <div className="sticky top-0 z-30">
          {impersonation && (
            <div
              role="status"
              className="h-9 flex items-center justify-center gap-2 px-4 text-[0.82rem] whitespace-nowrap border-b border-base-300"
              style={{ background: 'color-mix(in oklab, var(--color-warning) 22%, var(--color-base-100))' }}
            >
              {/* Only the company name truncates, so "Admin view" and "Return" always fit on a phone. */}
              <span className="shrink-0">Admin view</span>
              <span aria-hidden="true">·</span>
              <b className="truncate min-w-0">{impersonation.companyName}</b>
              <button
                type="button"
                onClick={endImpersonation}
                aria-label="Return to admin panel"
                className="ml-1 font-semibold underline underline-offset-4 shrink-0"
              >
                Return<span className="hidden sm:inline"> to admin</span>
              </button>
            </div>
          )}
          {/* Mobile top bar */}
          <div className="lg:hidden h-14 flex items-center gap-2 px-4 bg-base-100/90 backdrop-blur border-b border-base-300">
            <span className="grid place-items-center w-8 h-8 rounded-lg bg-primary text-primary-content font-extrabold text-sm shrink-0"
              style={{ fontFamily: 'var(--font-display)' }}>
              {initial}
            </span>
            <span className="font-bold flex-1 truncate" style={{ fontFamily: 'var(--font-display)' }}>
              {company?.name ?? 'DistroLedger'}
            </span>
            <ThemeToggle compact />
            <button className="btn btn-ghost btn-sm btn-circle" onClick={signOut} aria-label="Sign out">
              <LogOut size={18} />
            </button>
          </div>
        </div>

        <main className="flex-1 w-full">
          <div className="mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-10 py-6 lg:py-8 pb-24 lg:pb-8">
            <Outlet />
          </div>
        </main>

        {/* Mobile bottom tab bar */}
        <nav
          aria-label="Primary"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 bg-base-100/95 backdrop-blur border-t border-base-300"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="min-w-0">
              {({ isActive }) => (
                <span
                  className={`flex flex-col items-center justify-center gap-1 h-16 text-[0.66rem] font-semibold transition-colors ${
                    isActive ? 'text-primary' : 'text-secondary'
                  }`}
                >
                  <n.icon size={21} className="shrink-0" />
                  {n.short}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="drawer-side z-40">
        <label htmlFor="nav-drawer" aria-label="close sidebar" className="drawer-overlay" />
        {sidebar}
      </div>
    </div>
  )
}
