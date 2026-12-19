import { Building2, History, LayoutDashboard, LogOut, Moon, ShieldCheck, Sun, UserCog } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAdmin } from '../../auth/AdminContext'
import { ThemeToggle } from '../../components/ThemeToggle'
import { useThemeMode } from '../../theme/ThemeModeProvider'

const NAV = [
  { to: '/admin', label: 'Overview', short: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/companies', label: 'Companies', short: 'Companies', icon: Building2, end: false },
  { to: '/admin/admins', label: 'Admins', short: 'Admins', icon: ShieldCheck, end: false },
  { to: '/admin/activity', label: 'Activity', short: 'Activity', icon: History, end: false },
]
const ACCOUNT = { to: '/admin/account', label: 'Account', short: 'Account', icon: UserCog, end: false }

const railBtn =
  'tooltip tooltip-top flex-1 grid place-items-center h-10 rounded-lg transition-colors'

/** Platform admin shell: same chrome as the company app (dark rail, mobile top + tab bars). */
export function AdminLayout() {
  const { username, logout } = useAdmin()
  const { mode, toggle } = useThemeMode()
  const isDark = mode === 'dark'
  const [drawerOpen, setDrawerOpen] = useState(false)

  const sidebar = (
    <aside className="w-64 min-h-full flex flex-col bg-[#16201B] text-[#F5F3EE] [&_.btn]:text-[#F5F3EE]">
      <div className="flex items-center gap-3 px-5 h-16 shrink-0">
        <span
          className="grid place-items-center w-10 h-10 rounded-xl bg-primary text-primary-content font-extrabold text-lg"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          D
        </span>
        <div className="flex flex-col leading-tight min-w-0">
          <span className="font-bold truncate" style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem' }}>
            Admin console
          </span>
          <span className="text-[0.72rem] text-[#B9C3BD] truncate" title={username ?? undefined}>
            {username ? `Signed in as ${username}` : 'DistroLedger'}
          </span>
        </div>
      </div>
      <nav aria-label="Admin" className="flex flex-col gap-1 px-3 py-3 flex-1 overflow-y-auto">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setDrawerOpen(false)}>
            {({ isActive }) => (
              <span
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-150 ${
                  isActive ? 'bg-white/[0.09] text-white font-semibold' : 'text-[#B9C3BD] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <n.icon size={20} className="shrink-0" />
                <span className="text-[0.95rem]">{n.label}</span>
              </span>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="p-3 border-t border-white/10 flex items-center gap-1">
        <NavLink
          to={ACCOUNT.to}
          onClick={() => setDrawerOpen(false)}
          aria-label="Account"
          data-tip="Account"
          className={({ isActive }) =>
            `${railBtn} ${isActive ? 'bg-white/[0.09] text-white' : 'text-[#B9C3BD] hover:bg-white/[0.06] hover:text-white'}`
          }
        >
          <UserCog size={19} />
        </NavLink>
        <button
          onClick={toggle}
          aria-label={isDark ? 'Light mode' : 'Dark mode'}
          data-tip={isDark ? 'Light mode' : 'Dark mode'}
          className={`${railBtn} text-[#B9C3BD] hover:bg-white/[0.06] hover:text-white`}
        >
          {isDark ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <button
          onClick={logout}
          aria-label="Sign out"
          data-tip="Sign out"
          className={`${railBtn} text-[#B9C3BD] hover:bg-white/[0.06] hover:text-white`}
        >
          <LogOut size={19} />
        </button>
      </div>
    </aside>
  )

  return (
    <div className="drawer lg:drawer-open">
      <input
        id="admin-nav-drawer"
        type="checkbox"
        className="drawer-toggle"
        checked={drawerOpen}
        onChange={(e) => setDrawerOpen(e.target.checked)}
      />
      <div className="drawer-content flex flex-col min-h-screen">
        {/* Mobile top bar */}
        <div className="lg:hidden sticky top-0 z-30 h-14 flex items-center gap-2 px-4 bg-base-100/90 backdrop-blur border-b border-base-300">
          <span
            className="grid place-items-center w-8 h-8 rounded-lg bg-primary text-primary-content font-extrabold text-sm shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            D
          </span>
          <span className="flex-1 min-w-0 flex flex-col leading-tight">
            <span className="font-bold truncate" style={{ fontFamily: 'var(--font-display)' }}>Admin console</span>
            <span className="text-[0.7rem] text-secondary truncate">{username}</span>
          </span>
          <ThemeToggle compact />
          <button className="btn btn-ghost btn-sm btn-circle" onClick={logout} aria-label="Sign out">
            <LogOut size={18} />
          </button>
        </div>

        <main className="flex-1 w-full">
          <div className="mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-10 py-6 lg:py-8 pb-24 lg:pb-8">
            <Outlet />
          </div>
        </main>

        {/* Mobile bottom tab bar */}
        <nav
          aria-label="Admin"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 bg-base-100/95 backdrop-blur border-t border-base-300"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          {[...NAV, ACCOUNT].map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="min-w-0">
              {({ isActive }) => (
                <span
                  className={`flex flex-col items-center justify-center gap-1 h-16 text-[0.66rem] font-semibold transition-colors ${
                    isActive ? 'text-primary' : 'text-secondary'
                  }`}
                >
                  <n.icon size={21} className="shrink-0" />
                  <span className="truncate max-w-full px-1">{n.short}</span>
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="drawer-side z-40">
        <label htmlFor="admin-nav-drawer" aria-label="close sidebar" className="drawer-overlay" />
        {sidebar}
      </div>
    </div>
  )
}
