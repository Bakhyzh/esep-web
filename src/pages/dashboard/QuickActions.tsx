import { tr } from '../../lib/i18n'
import { ArrowLeftRight, ChartColumn, History, Copy } from 'lucide-react'
import { Link, useLocation } from 'react-router'

export function QuickActions({ onDetails, accountId }: { onDetails: () => void; accountId: number }) {
  const location = useLocation()
  return (
    <nav className="quick-actions" aria-label={tr("Quick actions")}>
      <Link to="/transfer" state={{ background: location, fromAccountId: accountId }} className="quick-action">
        <span className="quick-icon" aria-hidden="true"><ArrowLeftRight /></span>{tr("Transfer")}
      </Link>
      <button type="button" className="quick-action" onClick={onDetails}>
        <span className="quick-icon" aria-hidden="true"><Copy /></span>{tr("Account details")}
      </button>
      <Link to="/history" className="quick-action">
        <span className="quick-icon" aria-hidden="true"><History /></span>{tr("History")}
      </Link>
      <Link to="/analytics" className="quick-action">
        <span className="quick-icon" aria-hidden="true"><ChartColumn /></span>{tr("Analytics")}
      </Link>
    </nav>
  )
}
