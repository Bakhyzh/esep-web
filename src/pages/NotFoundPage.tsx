import { tr } from '../lib/i18n'
import { Link } from 'react-router'

export function NotFoundPage() {
  return <div className="empty">{tr("Page not found.")} <Link to="/accounts">{tr("Go to accounts")}</Link></div>
}
