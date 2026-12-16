import { tr } from '../lib/i18n'
interface PaginationProps {
  page: number
  totalPages: number
  totalElements: number
  onPage: (page: number) => void
}

export function Pagination({ page, totalPages, totalElements, onPage }: PaginationProps) {
  if (totalElements === 0) {
    return null
  }
  return (
    <div className="pagination">
      <span className="muted">{totalElements} {tr("operations · page")} {page + 1} {tr("of")} {Math.max(totalPages, 1)}</span>
      <div className="row">
        <button type="button" className="secondary" disabled={page === 0} onClick={() => onPage(page - 1)}>{tr("Previous")}</button>
        <button type="button" className="secondary" disabled={page + 1 >= totalPages} onClick={() => onPage(page + 1)}>{tr("Next")}</button>
      </div>
    </div>
  )
}
