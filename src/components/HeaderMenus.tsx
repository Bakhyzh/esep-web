import { tr, localize } from '../lib/i18n'
import { Link } from 'react-router'
import { isDemoMailbox, profileName } from '../lib/profile'
import { notificationText } from '../lib/notifications'
import { Bell, LogOut } from 'lucide-react'
import { notificationsApi } from '../api/esep'
import { useAuth, useToken } from '../auth/useAuth'
import { formatDateTime } from '../lib/format'
import { useApi } from '../lib/useApi'
import { ErrorState, Skeleton } from './States'
import { usePopover } from './usePopover'

/** Latest notifications (delivered through Kafka), loaded when the menu opens. */
export function NotificationsMenu() {
  const token = useToken()
  const { open, setOpen, root } = usePopover<HTMLDivElement>()
  const list = useApi(() => open ? notificationsApi.latest(token, 5) : Promise.resolve(null), [token, open])

  return (
    <div className="popover-root" ref={root}>
      <button type="button" className="icon-button" aria-label={tr("Notifications")} aria-expanded={open}
              aria-controls="notifications-panel" onClick={() => setOpen(!open)}>
        <Bell />
      </button>
      {open && (
        <div id="notifications-panel" className="popover" role="region" aria-label={tr("Latest notifications")}>
          <p className="popover-title">{tr("Notifications")}</p>
          {list.error ? <ErrorState error={list.error} onRetry={list.reload} />
            : !list.data ? <div className="popover-skeleton"><Skeleton /><Skeleton /><Skeleton /></div>
            : list.data.length === 0 ? <p className="muted">{tr("No notifications yet.")}</p>
            : (
              <ul className="notifications">
                {list.data.map(n => (
                  <li key={n.id}><span>{notificationText(n)}</span><span className="muted">{formatDateTime(n.createdAt)}</span></li>
                ))}
              </ul>
            )}
          <p className="popover-note">{tr("Notifications can take a moment to appear after a transfer.")}</p>
        </div>
      )}
    </div>
  )
}

export function ProfileMenu() {
  const { user, logout } = useAuth()
  const { open, setOpen, root } = usePopover<HTMLDivElement>()
  const email = user?.email ?? ''
  const name = user ? profileName(user) : tr('Loading…')

  return (
    <div className="popover-root" ref={root}>
      <button type="button" className="avatar-button" aria-label={tr("Profile menu")} aria-expanded={open}
              aria-controls="profile-panel" onClick={() => setOpen(!open)}>
        <span className="avatar" aria-hidden="true">{name[0] ?? '?'}</span>
      </button>
      {open && (
        <div id="profile-panel" className="popover profile-popover">
          <div className="profile-id">
            <span className="avatar large" aria-hidden="true">{name[0] ?? '?'}</span>
            <div>
              <strong className="profile-name">{name}</strong>
              <p className="profile-email">{isDemoMailbox(email) ? localize('Demo inbox', 'Тестовый ящик') : email}</p>
              <p className="muted">{user?.role === 'ADMIN' ? tr("Administrator") : tr("Personal account")} · ID {user?.id}</p>
            </div>
          </div>
          {user?.role === 'ADMIN' && <>
            <Link className="menu-item text-link" to="/admin" onClick={() => setOpen(false)}>{localize('Administration', 'Администрирование')}</Link>
            <Link className="menu-item text-link" to="/accounts" onClick={() => setOpen(false)}>{localize('Personal wallet', 'Личный кошелёк')}</Link>
          </>}
          <button type="button" className="secondary menu-item" onClick={() => logout('manual')}>
            <LogOut className="icon" aria-hidden="true" />{tr("Sign out")}
          </button>
        </div>
      )}
    </div>
  )
}
