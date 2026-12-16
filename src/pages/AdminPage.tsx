import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api/client'
import { accountsApi, depositsApi } from '../api/esep'
import type { Account } from '../api/types'
import { useAuth, useToken } from '../auth/useAuth'
import { Alert } from '../components/Alert'
import { Field } from '../components/Field'
import { useDataVersion } from '../lib/dataVersion'
import { unitsToDecimal, toUnits } from '../lib/decimal'
import { errorMessage } from '../lib/errors'
import { formatMoney, validateAmount } from '../lib/format'
import { localize, tr } from '../lib/i18n'
import { clearDeposit, savedDeposit, storeDeposit } from '../lib/pendingDeposit'

export function AdminPage() {
  const { user } = useAuth()
  if (user?.role !== 'ADMIN') return <div className="card">
    <Alert kind="error">{tr('You do not have permission to do this.')}</Alert>
    <Link to="/accounts">{tr('Accounts')}</Link>
  </div>
  return <div className="admin-page">
    <h1>{localize('Administration', 'Администрирование')}</h1>
    <Link to="/accounts">{localize('Personal wallet', 'Личный кошелёк')}</Link>
    <section className="card">
      <h2>{localize('Deposit test funds', 'Пополнение тестовыми средствами')}</h2>
      <p className="secondary">{localize(
        'Funds come from the system account in the recipient’s currency. Your personal balance stays unchanged.',
        'Деньги поступят с системного счёта в валюте получателя. Ваш личный баланс останется прежним.')}</p>
      <DepositForm key={user.id} userId={user.id} />
    </section>
  </div>
}

function DepositForm({ userId }: { userId: number }) {
  const token = useToken()
  const { bump } = useDataVersion()
  const [initial] = useState(() => savedDeposit(userId))
  const [blocked, setBlocked] = useState(initial.blocked)
  const [accountId, setAccountId] = useState('')
  const [recipient, setRecipient] = useState<Account | null>(null)
  const [amount, setAmount] = useState('')
  const [draft, setDraft] = useState(initial.pending)
  const [unknown, setUnknown] = useState(!!initial.pending)
  const [done, setDone] = useState<number | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const normalized = amount.trim().replace(',', '.')
  const amountError = validateAmount(normalized)
  const validId = /^[1-9]\d*$/.test(accountId) && Number.isSafeInteger(Number(accountId))

  function reset() {
    setAccountId('')
    setAmount('')
    setRecipient(null)
    setDraft(null)
    setDone(null)
    setError(null)
    setUnknown(false)
  }

  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError(null)
    try { await action() }
    catch (err) { setError(err) }
    finally {
      lock.current = false
      setBusy(false)
    }
  }

  function review(event: FormEvent) {
    event.preventDefault()
    if (busy || !validId || draft) return
    if (!recipient) {
      void run(async () => {
        const account = await accountsApi.get(token, Number(accountId))
        if (account.type !== 'USER') throw new ApiError(422, 'SYSTEM_ACCOUNT_OPERATION', '')
        if (account.status !== 'ACTIVE') throw new ApiError(422, 'ACCOUNT_CLOSED', '')
        setRecipient(account)
      })
    } else if (!amountError) {
      setDraft({ accountId: recipient.id, currency: recipient.currency, amount: normalized, key: crypto.randomUUID() })
    }
  }

  function resolve(checkOnly: boolean) {
    if (!draft || done || blocked) return
    void run(async () => {
      try { storeDeposit(userId, draft) }
      catch { setBlocked(true); return }
      const release = () => {
        try { clearDeposit(userId, draft.key) }
        catch { setBlocked(true) }
      }
      try {
        const tx = checkOnly ? await depositsApi.lookup(token, draft) : await depositsApi.submit(token, draft)
        if (!tx) { setUnknown(true); return }
        setDone(tx.id)
        setUnknown(false)
        release()
        bump()
      } catch (err) {
        // An unavailable lookup or a rejection during recovery cannot disprove a previous commit.
        if (!unknown && !checkOnly && err instanceof ApiError && !err.isRetryable &&
            [400, 403, 404, 409, 422].includes(err.status) && err.code !== 'IDEMPOTENCY_KEY_REUSED') {
          release()
          setDraft(null)
        } else setUnknown(true)
        throw err
      }
    })
  }

  if (blocked) return <Alert kind="error">{localize(
    'Cannot read or save this deposit safely. Check the ledger before starting a new one.',
    'Не удалось безопасно сохранить или прочитать пополнение. Перед новой операцией сверьте проводки.')}</Alert>

  return <>
    {error !== null && <Alert kind="error">{errorMessage(error)}</Alert>}
    {!draft ? <form onSubmit={review} noValidate>
      <Field label={localize('Recipient account ID', 'ID счёта получателя')}
             error={accountId && !validId ? tr('Enter the recipient account number') : undefined}>
        <input inputMode="numeric" autoComplete="off" value={accountId} disabled={busy || !!recipient}
               onChange={e => { setError(null); setAccountId(e.target.value.trim()) }} />
      </Field>
      {recipient && <>
        <strong>{tr('Account #')}{recipient.id} · {recipient.currency} · {tr('Active')}</strong>
        <Field label={tr('Amount') + ', ' + recipient.currency} error={amount && amountError || undefined}
               hint={localize('Up to 4 decimal places', 'До 4 знаков после запятой')}>
          <input inputMode="decimal" autoComplete="off" value={amount} disabled={busy}
                 onChange={e => { setError(null); setAmount(e.target.value) }} />
        </Field>
      </>}
      <button type="submit" disabled={busy || !validId || (!!recipient && !!amountError)}>
        {busy ? tr('Loading…') : recipient ? localize('Review deposit', 'Проверить пополнение') :
          localize('Verify account', 'Проверить счёт')}
      </button>
      {recipient && <button type="button" className="secondary" onClick={reset}>{localize('Change account', 'Изменить счёт')}</button>}
    </form> : <>
      <dl className="summary">
        <div><dt>{localize('Recipient', 'Получатель')}</dt><dd>#{draft.accountId} · {draft.currency}</dd></div>
        <div><dt>{tr('Amount')}</dt><dd>{formatMoney(unitsToDecimal(toUnits(draft.amount)), draft.currency)}</dd></div>
      </dl>
      {done ? <>
        <Alert kind="success" title={localize('Deposit completed', 'Счёт пополнен')}>
          {localize('Transaction ID', 'ID операции')} #{done}
        </Alert>
        <button type="button" onClick={reset}>{localize('New deposit', 'Новое пополнение')}</button>
      </> : <>
        {unknown && <>
          <Alert kind="info">{localize(
            'Result unknown. The original key is saved in this tab. Check status or retry this exact deposit.',
            'Результат неизвестен. Ключ сохранён в этой вкладке. Проверьте статус или повторите пополнение с прежними реквизитами.')}</Alert>
          <button type="button" disabled={busy} onClick={() => resolve(true)}>{localize('Check status', 'Проверить статус')}</button>
        </>}
        <button type="button" className={unknown ? 'secondary' : ''} disabled={busy} onClick={() => resolve(false)}>
          {busy ? tr('Loading…') : unknown ? localize('Retry with the same key', 'Повторить с тем же ключом') :
            localize('Confirm deposit', 'Подтвердить пополнение')}
        </button>
        {!unknown && <button type="button" disabled={busy} className="secondary" onClick={() => setDraft(null)}>{tr('Back')}</button>}
      </>}
    </>}
  </>
}
