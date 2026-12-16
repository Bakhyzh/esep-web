import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { historyApi } from '../api/esep'
import { useToken } from '../auth/useAuth'
import { formatDateTime, formatMoney } from '../lib/format'
import { localize, tr } from '../lib/i18n'
import { useApi } from '../lib/useApi'
import { Sheet } from './Sheet'
import { ErrorState } from './States'

interface Selection { id: number; currency: string }

export function OperationLink({ id, currency, children }: Selection & { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="operation-link" aria-haspopup="dialog" aria-label={localize('Transaction details', 'Детали операции') + ' #' + id}
            onClick={() => setOpen(true)}>{children}
    </button>
    {open && createPortal(<Details id={id} currency={currency} close={() => setOpen(false)} />, document.body)}
  </>
}

function Details({ id, currency, close }: Selection & { close: () => void }) {
  const token = useToken()
  const { data, error, reload } = useApi(signal => historyApi.details(token, id, signal), [token, id])
  const type = { TRANSFER: tr('Transfer'), DEPOSIT: tr('Deposit'), WITHDRAWAL: tr('Withdrawal') }
  return <Sheet title={localize('Transaction details', 'Детали операции')}
                closeLabel={localize('Close details', 'Закрыть детали')} onClose={close}>
    {error ? <ErrorState error={error} onRetry={reload} />
      : !data ? <p role="status">{tr('Loading…')}</p>
      : <>
        <div className="confirm-amount">
          <span className="hero-label">{type[data.type]} · {currency}</span>
          <strong>{formatMoney(data.entries[0].amount, currency)}</strong>
        </div>
        <dl className="summary">
          <div><dt>{localize('Transaction ID', 'ID операции')}</dt><dd>#{data.id}</dd></div>
          <div><dt>{tr('Date')}</dt><dd>{formatDateTime(data.createdAt)}</dd></div>
          <div><dt>{localize('Status', 'Статус')}</dt><dd>{localize('Completed', 'Выполнена')}</dd></div>
          <div><dt>{data.type === 'DEPOSIT' ? localize('System account', 'Системный счёт') :
            localize('From account', 'Счёт списания')}</dt><dd>#{data.entries.find(e => e.direction === 'DEBIT')?.accountId}</dd></div>
          <div><dt>{localize('To account', 'Счёт зачисления')}</dt><dd>#{data.entries.find(e => e.direction === 'CREDIT')?.accountId}</dd></div>
        </dl>
      </>}
  </Sheet>
}
