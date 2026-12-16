import { tr, localize } from '../lib/i18n'
import { clearPending, pendingState, savePending, type PendingTransfer } from '../lib/pendingTransfer'
import { ChevronLeft } from 'lucide-react'
import { m } from 'motion/react'
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, type Location } from 'react-router'
import { ApiError } from '../api/client'
import { accountsApi, transfersApi, type TransferResult } from '../api/esep'
import type { Account } from '../api/types'
import { useAuth, useToken } from '../auth/useAuth'
import { Alert } from '../components/Alert'
import { Field } from '../components/Field'
import { Sheet } from '../components/Sheet'
import { ErrorState, Skeleton } from '../components/States'
import { cardTheme, maskedNumber } from '../lib/cards'
import { useDataVersion } from '../lib/dataVersion'
import { errorMessage } from '../lib/errors'
import { cleanAmount, formatMoney, groupDigits, validateAmount } from '../lib/format'
import { useMotionDisabled } from '../lib/motion'
import { useApi } from '../lib/useApi'
import { SuccessMark } from './transfer/SuccessMark'

const newKey = () => crypto.randomUUID()

type Step = 'source' | 'recipient' | 'amount' | 'confirm' | 'done'
const STEPS: Step[] = ['source', 'recipient', 'amount', 'confirm']
const titles = (): Record<Step, string> => ({
  source: tr("From which account"), recipient: tr("Recipient"), amount: tr("How much to send"), confirm: tr("Confirm transfer"), done: tr("Transfer"),
})

interface Completed { transfer: TransferResult; from: Account; toId: string; amount: string }

const isAccountNumber = (value: string) =>
  /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value)) && Number(value) > 0

/**
 * The transfer as a sheet (bottom sheet on phones, modal on desktop) in 4 steps + a success screen.
 *
 * Idempotency: one key per logical transfer. A retry after a network error or a 5xx reuses the key,
 * so the server returns the original result instead of moving the money twice.
 * A pending draft is immutable until a verified result or a definitive rejection.
 */
export function TransferPage() {
  const { user } = useAuth()
  if (!user) return <p role="status">{tr("Waiting for your profile…")}</p>
  return <TransferForm key={user.id} userId={user.id} />
}

function TransferForm({ userId }: { userId: number }) {
  const token = useToken()
  const [initial] = useState(() => pendingState(userId))
  const [blocked, setBlocked] = useState(initial.blocked)
  const [pending, setPending] = useState(initial.item)
  const [checking, setChecking] = useState(Boolean(initial.item))
  const sending = useRef(false)
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { background?: Location; fromAccountId?: number } | null
  const { bump } = useDataVersion()
  const noMotion = useMotionDisabled()
  const accounts = useApi(signal => accountsApi.list(token, signal), [token])
  const [step, setStep] = useState<Step>(initial.item ? 'confirm' : 'source')
  const [fromId, setFromId] = useState(initial.item ? String(initial.item.fromAccountId) : state?.fromAccountId ? String(state.fromAccountId) : '')
  const [toId, setToId] = useState(initial.item ? String(initial.item.toAccountId) : '')
  const [amount, setAmount] = useState(initial.item?.amount ?? '')
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => initial.item?.key ?? newKey())
  const [touched, setTouched] = useState({ recipient: false, amount: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [completed, setCompleted] = useState<Completed | null>(null)

  const active = useMemo(() => (accounts.data ?? []).filter(a => a.status === 'ACTIVE'), [accounts.data])
  const from = completed?.from ?? (pending
    ? accounts.data?.find(a => a.id === pending.fromAccountId && a.userId === userId)
    : fromId ? active.find(a => String(a.id) === fromId) : active[0])
  const apiError = error instanceof ApiError ? error : null

  function edit(setter: (value: string) => void) {
    return (value: string) => {
      setter(value)
      setIdempotencyKey(newKey())   // different request = different operation
      setError(null)
    }
  }

  const toError = (touched.recipient && !isAccountNumber(toId) ? tr("Enter the recipient account number") : null)
    ?? (apiError?.fieldErrors.toAccountId ? tr("Enter the recipient account number") : undefined)
  const amountError = (touched.amount ? validateAmount(amount) : null) ?? (apiError?.fieldErrors.amount ? tr("Enter a positive amount with up to 4 decimals.") : undefined)

  function close() {
    if (sending.current) return
    if (state?.background) navigate(-1)
    else navigate('/accounts', { replace: true })
  }

  function next(event: FormEvent) {
    event.preventDefault()
    if (step === 'source') setStep('recipient')
    else if (step === 'recipient') {
      setTouched(t => ({ ...t, recipient: true }))
      if (isAccountNumber(toId)) setStep('amount')
    } else if (step === 'amount') {
      setTouched(t => ({ ...t, amount: true }))
      if (!validateAmount(amount)) setStep('confirm')
    } else if (step === 'confirm') {
      void send()
    }
  }

  function finish(item: PendingTransfer, transfer: TransferResult, source: Account) {
    try { clearPending(userId, item.key) } catch { setBlocked(true) }
    setPending(null)
    setError(null)
    setCompleted({ transfer, from: source, toId: String(item.toAccountId), amount: item.amount })
    setStep('done')
    setAmount('')
    setTouched({ recipient: false, amount: false })
    setIdempotencyKey(newKey())
    accounts.reload()
    bump()
  }

  const finishLookup = useEffectEvent(finish)

  // Reload / PKCE return: query only. An absent row could still be in flight.
  useEffect(() => {
    if (!checking || !pending || !from) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])
    transfersApi.lookup(token, pending.key, pending, signal).then(tx => {
      if (controller.signal.aborted) return
      setChecking(false)
      if (tx) finishLookup(pending, { transaction: tx, replayed: true }, from)
    }).catch(err => {
      if (!controller.signal.aborted) { setChecking(false); setError(err) }
    })
    return () => controller.abort()
  }, [token, pending, from, checking])

  async function send() {
    if (!from || sending.current || checking || blocked || apiError?.code === 'IDEMPOTENCY_KEY_REUSED') return
    const item = pending ?? { key: idempotencyKey, fromAccountId: from.id, toAccountId: Number(toId), amount: amount.trim() }
    try {
      savePending(userId, item)
    } catch {
      setBlocked(true)
      return
    }
    sending.current = true
    setBusy(true)
    setError(null)
    setPending(item)
    try {
      const result = await transfersApi.transfer(token, item.key, item.fromAccountId, item.toAccountId, item.amount)
      finish(item, result, from)
    } catch (err) {
      setError(err)
      if (err instanceof ApiError && [400, 404, 422].includes(err.status) &&
          !['UNKNOWN', 'IDEMPOTENCY_KEY_REUSED'].includes(err.code)) {
        try { clearPending(userId, item.key) } catch { setBlocked(true) }
        setPending(null)
        if (err.fieldErrors.toAccountId) setStep('recipient')
        else if (err.fieldErrors.amount) setStep('amount')
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  function restart() {
    setCompleted(null)
    setToId('')
    setError(null)
    setStep('source')
  }

  const index = STEPS.indexOf(step)
  const back = !busy && !pending && index > 0 && step !== 'done'
    ? <button type="button" className="icon-button" aria-label={tr("Back")} onClick={() => setStep(STEPS[index - 1])}><ChevronLeft /></button>
    : null

  return (
    <Sheet title={titles()[step]} closeLabel={tr("Close transfer")} onClose={close} leading={back}>
      {step !== 'done' && (
        <div className="steps" aria-label={`${tr("Step")} ${index + 1} ${tr("of")} ${STEPS.length}`}>
          <span className="steps-text">{tr("Step")} {index + 1} {tr("of")} {STEPS.length}</span>
          <span className="steps-bar" aria-hidden="true"><span style={{ transform: `scaleX(${(index + 1) / STEPS.length})` }} /></span>
        </div>
      )}

      {blocked && step !== 'done' ? (
        <Alert kind="error">{tr("Cannot safely save or read the transfer. Check your history before starting another transfer.")}</Alert>
      ) : accounts.loading && !accounts.data ? <div className="sheet-skeleton"><Skeleton className="mini" /><Skeleton className="mini" /></div>
        : accounts.error ? <ErrorState error={accounts.error} onRetry={accounts.reload} />
        : (pending || fromId) && !from ? <Alert kind="error">{tr("The original account is unavailable. Check your history.")}</Alert>
        : !from ? (
          <div className="state">
            <p>{tr("You need an account first.")}</p>
            <Link to="/accounts" className="button-link">{tr("Open an account")}</Link>
          </div>
        ) : (
          <m.form key={step} className="step" onSubmit={next} noValidate
                  initial={noMotion ? false : { opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
            {step === 'source' && (
              <fieldset className="source-list">
                <legend className="visually-hidden">{tr("From account")}</legend>
                {active.map(account => (
                  <label key={account.id} className="mini-card selectable" data-theme={cardTheme(account.currency)}>
                    <input type="radio" name="from" value={account.id} checked={account.id === from.id}
                           onChange={() => edit(setFromId)(String(account.id))} />
                    <span>{account.currency} · {maskedNumber(account.id)}</span>
                    <strong>{formatMoney(account.balance, account.currency)}</strong>
                  </label>
                ))}
              </fieldset>
            )}

            {step === 'recipient' && (
              <Field label={tr("To account number")} error={toError}
                     hint={localize('Use the recipient’s account number in ', 'Укажите номер счёта получателя в ') + from.currency}>
                <input inputMode="numeric" autoComplete="off" placeholder={tr("e.g. 6")} autoFocus value={toId}
                       onChange={e => edit(setToId)(e.target.value)} />
              </Field>
            )}

            {step === 'amount' && (
              <AmountInput currency={from.currency} value={amount} error={amountError}
                           hint={localize('Available ', 'Доступно ') + formatMoney(from.balance, from.currency) + localize(' · up to 4 decimals', ' · до 4 знаков после запятой')}
                           onChange={edit(setAmount)} />
            )}

            {step === 'confirm' && (
              <>
                <div className="confirm-amount">
                  <span className="hero-label">{tr("You send")}</span>
                  <strong>{formatMoney(amount.trim() as `${number}`, from.currency)}</strong>
                </div>
                <dl className="summary">
                  <div><dt>{localize('From', 'Счёт списания')}</dt><dd>{from.currency} · #{from.id}</dd></div>
                  <div><dt>{localize('To', 'Получатель')}</dt><dd>{tr("Account #")}{toId.trim()}</dd></div>
                  <div><dt>{tr("Idempotency key")}</dt><dd><code>{idempotencyKey.slice(0, 8)}…</code></dd></div>
                </dl>
                {pending && !busy && (
                  <Alert kind="info">
                    {checking ? tr("Checking the original transfer…") : tr("No confirmed result yet. Retry only this exact transfer or check its status again.")}
                  </Alert>
                )}
                {apiError && !apiError.fieldErrors.toAccountId && !apiError.fieldErrors.amount && (
                  <Alert kind="error" title={apiError.isRetryable ? tr("The transfer may not have gone through") : undefined}>
                    {errorMessage(apiError)}
                    {apiError.isRetryable && ' ' + tr("Retrying is safe: it will not send the money twice.")}
                  </Alert>
                )}
                {error !== null && !apiError && <Alert kind="error">{errorMessage(error)}</Alert>}
              </>
            )}

            {step === 'done' && completed && (
              <div className="transfer-success">
                <SuccessMark />
                <h3>{completed.transfer.replayed ? tr("Already processed") : tr("Transfer completed")}</h3>
                <p className="success-amount">{formatMoney(completed.amount as `${number}`, completed.from.currency)}</p>
                <p className="secondary">
                  {completed.transfer.replayed
                    ? tr("This transfer had already been completed earlier; money was not moved twice.")
                    : localize('To account #', 'На счёт №') + completed.toId + localize(' · transaction #', ' · операция №') + completed.transfer.transaction.id}
                </p>
              </div>
            )}

            <div className="step-actions">
              {step === 'done' ? (
                <>
                  <button type="button" disabled={blocked} className="secondary" onClick={restart}>{tr("New transfer")}</button>
                  <button type="button" onClick={close}>{tr("Done")}</button>
                </>
              ) : step === 'confirm' ? (
                <>
                  {pending && !busy && (
                    <button type="button" className="secondary" disabled={checking}
                            onClick={() => { setChecking(true); setError(null) }}>{tr("Check status")}</button>
                  )}
                  <button type="submit" disabled={busy || checking || apiError?.code === 'IDEMPOTENCY_KEY_REUSED'}>
                    {busy ? tr("Sending…") : pending || apiError?.isRetryable ? tr("Try again") : tr("Send")}
                  </button>
                </>
              ) : (
                <button type="submit">{tr("Continue")}</button>
              )}
            </div>
          </m.form>
        )}
    </Sheet>
  )
}

interface AmountInputProps {
  currency: string
  value: string
  error?: string | null
  hint: string
  onChange: (raw: string) => void
}

/** Large amount field: decimal keypad on phones, thousands grouped while typing; the state keeps the raw string. */
function AmountInput({ currency, value, error, hint, onChange }: AmountInputProps) {
  const input = useRef<HTMLInputElement>(null)
  const caret = useRef<number | null>(null)

  // keep the caret after the same digit when grouping inserts or removes spaces
  useLayoutEffect(() => {
    const element = input.current
    if (caret.current === null || !element) return
    let seen = 0
    let position = 0
    while (position < element.value.length && seen < caret.current) {
      if (/[\d.,]/.test(element.value[position])) seen++
      position++
    }
    element.setSelectionRange(position, position)
    caret.current = null
  }, [value])

  return (
    <div className="amount-field">
      <Field label={tr('Amount') + ', ' + currency} error={error ?? undefined} hint={hint}>
        <input ref={input} className="amount-input" inputMode="decimal" autoComplete="off" placeholder="0" autoFocus
               value={groupDigits(value)}
               onChange={e => {
                 const typed = e.target.value
                 if (!/^[\d\u2009 ]*(?:[.,]\d*)?$/.test(typed)) {
                   onChange('')
                   return
                 }
                 caret.current = cleanAmount(typed.slice(0, e.target.selectionStart ?? typed.length)).length
                 onChange(cleanAmount(typed))
               }} />
      </Field>
    </div>
  )
}
