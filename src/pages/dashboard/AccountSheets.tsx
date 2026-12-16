import { tr, localize } from '../../lib/i18n'
import { Copy } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { Account } from '../../api/types'
import { Alert } from '../../components/Alert'
import { Sheet } from '../../components/Sheet'
import { useToast } from '../../components/toast'
import { CURRENCIES, cardTheme, maskedNumber } from '../../lib/cards'
import { errorMessage } from '../../lib/errors'
import { formatMoney } from '../../lib/format'
import { CurrencyPills } from './CurrencyPicker'

/** Currency choice + "Open account"; used in the empty state and in the "New account" sheet. */
export function OpenAccountForm({ busy, error, onCreate }:
  { busy: boolean; error: unknown; onCreate: (currency: string) => void }) {
  const [currency, setCurrency] = useState('KZT')
  function submit(event: FormEvent) {
    event.preventDefault()
    onCreate(currency)
  }
  return (
    <form className="open-form" onSubmit={submit}>
      <CurrencyPills label={tr("Currency")} options={CURRENCIES} value={currency} onChange={setCurrency} />
      {error !== null && <Alert kind="error">{errorMessage(error)}</Alert>}
      <button type="submit" disabled={busy}>{busy ? tr("Opening…") : tr("Open account")}</button>
      <p className="muted small">{tr("New accounts start at zero. Money arrives by a transfer or an admin deposit.")}</p>
    </form>
  )
}

export function NewAccountSheet({ busy, error, onCreate, onClose }:
  { busy: boolean; error: unknown; onCreate: (currency: string) => void; onClose: () => void }) {
  return (
    <Sheet title={tr("New account")} closeLabel={tr("Close new account")} onClose={onClose}>
      <p className="secondary">{tr("One active account per currency.")}</p>
      <OpenAccountForm busy={busy} error={error} onCreate={onCreate} />
    </Sheet>
  )
}

/**
 * Users cannot deposit by themselves in esep-api (deposits are an admin operation), so "Account details" explains
 * how money arrives and lets the user copy the account number to share.
 */
export function AccountDetailsSheet({ account, onClose }: { account: Account; onClose: () => void }) {
  const toast = useToast()
  async function copy() {
    try {
      await navigator.clipboard.writeText(String(account.id))
      toast('success', localize('Account number copied', 'Номер счёта скопирован'))
    } catch {
      toast('error', tr("Could not copy. Select the number and copy it manually."))
    }
  }
  return (
    <Sheet title={tr("Account details")} closeLabel={tr("Close account details")} onClose={onClose}>
      <div className="mini-card" data-theme={cardTheme(account.currency)}>
        <span>{account.currency} · {maskedNumber(account.id)}</span>
        <strong>{formatMoney(account.balance, account.currency)}</strong>
      </div>
      <p className="secondary">{localize('Share this number to receive a transfer in', 'Сообщите этот номер для получения перевода в')} {account.currency}.</p>
      <div className="copy-row">
        <span className="copy-value">{account.id}</span>
        <button type="button" className="secondary" onClick={copy}><Copy className="icon" aria-hidden="true" />{tr("Copy number")}</button>
      </div>
      <p className="muted small">{localize('An operator can also make a deposit using this number.', 'Оператор также может пополнить этот счёт по номеру.')}</p>
    </Sheet>
  )
}
