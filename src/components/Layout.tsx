import { tr, localize } from '../lib/i18n'
import { useAuth } from '../auth/useAuth'
import { LanguageSwitch } from './LanguageSwitch'
import { Landmark, ArrowLeftRight, ChartColumn, History, WalletCards } from 'lucide-react'
import { m } from 'motion/react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useMotionDisabled } from '../lib/motion'
import { Logo } from './Brand'
import { NotificationsMenu, ProfileMenu } from './HeaderMenus'

const links = () => [
  { to: '/accounts', label: tr("Accounts"), icon: WalletCards },
  { to: '/transfer', label: tr("Transfer"), icon: ArrowLeftRight },
  { to: '/history', label: tr("History"), icon: History },
  { to: '/analytics', label: tr("Analytics"), icon: ChartColumn },
]

/** Desktop: header + narrow icon sidebar. Phone: header + bottom tab bar (one <nav>, restyled by CSS). */
export function Layout() {
  const { user } = useAuth()
  const items = links()
  if (user?.role === 'ADMIN') items.push({ to: '/admin', label: localize('Administration', 'Администрирование'), icon: Landmark })
  const location = useLocation()
  const noMotion = useMotionDisabled()
  return (
    <div className="shell">
      <header className="app-header">
        <NavLink to="/accounts" className="brand"><Logo />Esep</NavLink>
        <div className="header-actions">
          <LanguageSwitch />
          <NotificationsMenu />
          <ProfileMenu />
        </div>
      </header>
      <nav className={user?.role === "ADMIN" ? "nav nav-admin" : "nav"} aria-label={tr("Main")}>
        {items.map(({ to, label, icon: Icon }) => (
          // the transfer sheet opens over the current page, which stays rendered behind it
          <NavLink key={to} to={to} aria-label={label} state={to === '/transfer' ? { background: location } : undefined}>
            <Icon className="nav-icon" aria-hidden="true" />
            <span>{to === '/admin' ? localize('Admin', 'Админ') : label}</span>
          </NavLink>
        ))}
      </nav>
      <m.main key={location.pathname} className="page"
              initial={noMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
        <Outlet />
      </m.main>
    </div>
  )
}
