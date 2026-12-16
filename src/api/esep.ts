import { isDecimal, toUnits } from '../lib/decimal'
import { type ApiResponse, invalidResponse, request } from './client'
import type {
  Account, MonthlyComparison, MovingAveragePoint, Notification, Operation, Page, Period,
  SpendingPoint, TokenResponse, TopTransaction, Transaction, UserResponse,
} from './types'

/** Region time zone of the browser (e.g. "Asia/Almaty"): the backend computes day boundaries in it. */
export const BROWSER_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export const authApi = {
  login: (email: string, password: string) =>
    request<TokenResponse>('/api/auth/login', { method: 'POST', body: { email, password } }).then(r => r.data),
  register: (email: string, password: string) =>
    request<UserResponse>('/api/auth/register', { method: 'POST', body: { email, password } }).then(r => r.data),
  me: (token: string, signal?: AbortSignal) => request<UserResponse>('/api/auth/me', { token, signal })
    .then(checked<UserResponse>(u => u.id > 0 && typeof u.email === 'string' && ['USER', 'ADMIN'].includes(u.role))),
}

function checked<T>(predicate: (value: T) => boolean) {
  return (response: ApiResponse<T>) => {
    if (!predicate(response.data)) throw invalidResponse(response.status)
    return response.data
  }
}

function listOf<T>(predicate: (row: T) => boolean) {
  return checked<T[]>(data => Array.isArray(data) && data.every(row => row && predicate(row)))
}

const validTime = (s: string) => typeof s === 'string' && Number.isFinite(Date.parse(s))
const count = (n: number) => Number.isSafeInteger(n) && n >= 0
const validOperation = (op: Operation) => op?.entryId > 0 && op.transactionId > 0 && op.accountId > 0 &&
  ['DEBIT', 'CREDIT'].includes(op.direction) && ['DEPOSIT', 'TRANSFER', 'WITHDRAWAL'].includes(op.type) &&
  (op.type === 'DEPOSIT' || (op.counterpartyAccountId ?? 0) > 0) && isDecimal(op.amount) &&
  /^[A-Z]{3}$/.test(op.currency) && validTime(op.createdAt)

function validAccount(account: Account) {
  return account?.id > 0 && account.userId > 0 && isDecimal(account.balance) &&
    ['ACTIVE', 'CLOSED'].includes(account.status) && /^[A-Z]{3}$/.test(account.currency)
}

export const accountsApi = {
  get: (token: string, id: number) =>
    request<Account>(`/api/accounts/${id}`, { token, signal: AbortSignal.timeout(15_000) })
      .then(checked<Account>(a => validAccount(a) && a.id === id && ['USER', 'SYSTEM'].includes(a.type))),
  list: (token: string, signal?: AbortSignal) => request<Account[]>('/api/accounts', { token, signal }).then(listOf(validAccount)),
  create: (token: string, currency: string) =>
    request<Account>('/api/accounts', { method: 'POST', token, body: { currency } }).then(checked(validAccount)),
  close: (token: string, id: number) =>
    request<Account>(`/api/accounts/${id}/close`, { method: 'POST', token }).then(checked(validAccount)),
}

export interface TransferResult { transaction: Transaction; replayed: boolean }

export interface TransferDraft { fromAccountId: number; toAccountId: number; amount: string }

function verified(tx: Transaction, draft: TransferDraft, status: number): Transaction {
  const matches = (direction: 'DEBIT' | 'CREDIT', id: number) =>
    tx.entries.some(e => e?.direction === direction && e.accountId === id &&
      isDecimal(e.amount) && toUnits(e.amount) === toUnits(draft.amount))
  if (!(tx?.id > 0) || tx.type !== 'TRANSFER' || tx.status !== 'COMPLETED' ||
      !Array.isArray(tx.entries) || tx.entries.length !== 2 ||
      !matches('DEBIT', draft.fromAccountId) || !matches('CREDIT', draft.toAccountId)) {
    throw invalidResponse(status)
  }
  return tx
}

export const transfersApi = {
  lookup: async (token: string, key: string, draft: TransferDraft, signal?: AbortSignal) => {
    const { data, status } = await request<Transaction | null>('/api/transactions/by-key', {
      token, signal, headers: { 'Idempotency-Key': key }, allowNoContent: true,
    })
    return data === null ? null : verified(data, draft, status)
  },
  /** amount is a decimal string: money never goes through a JS float on the way to the server. */
  transfer: async (token: string, idempotencyKey: string, fromAccountId: number, toAccountId: number,
                   amount: string): Promise<TransferResult> => {
    const response = await request<Transaction>('/api/transfers', {
      method: 'POST',
      signal: AbortSignal.timeout(20_000),
      token,
      headers: { 'Idempotency-Key': idempotencyKey },
      body: { fromAccountId, toAccountId, amount },
    })
    const transaction = verified(response.data, { fromAccountId, toAccountId, amount }, response.status)
    return { transaction, replayed: response.headers.get('Idempotent-Replayed') === 'true' }
  },
}

export interface HistoryQuery { accountId?: number; from?: string; to?: string; page: number; size: number }

// Currency comes from the account or report. Ledger returns two postings for each book transfer.
function balanced(tx: Transaction) {
  if (!(tx?.id > 0) || !['TRANSFER', 'DEPOSIT', 'WITHDRAWAL'].includes(tx.type) ||
      tx.status !== 'COMPLETED' || !validTime(tx.createdAt) ||
      !Array.isArray(tx.entries) || tx.entries.length !== 2) return false
  const debit = tx.entries.find(e => e?.direction === 'DEBIT')
  const credit = tx.entries.find(e => e?.direction === 'CREDIT')
  return !!debit && !!credit && debit.accountId > 0 && credit.accountId > 0 &&
    debit.accountId !== credit.accountId && isDecimal(debit.amount) && isDecimal(credit.amount) &&
    toUnits(debit.amount) > 0n && toUnits(debit.amount) === toUnits(credit.amount)
}

export interface DepositDraft { accountId: number; amount: string; currency: string; key: string }

export function verifiedDeposit(tx: Transaction, draft: DepositDraft, status: number) {
  if (!balanced(tx) || tx.type !== 'DEPOSIT' || !tx.entries.some(e =>
    e.direction === 'CREDIT' && e.accountId === draft.accountId && toUnits(e.amount) === toUnits(draft.amount))) {
    throw invalidResponse(status)
  }
  return tx
}

export const depositsApi = {
  submit: async (token: string, draft: DepositDraft) => {
    const { data, status } = await request<Transaction>('/api/deposits', {
      method: 'POST', token, signal: AbortSignal.timeout(20_000),
      body: { accountId: draft.accountId, amount: draft.amount },
      headers: { 'Idempotency-Key': draft.key },
    })
    return verifiedDeposit(data, draft, status)
  },
  lookup: async (token: string, draft: DepositDraft) => {
    const { data, status } = await request<Transaction | null>('/api/transactions/by-key', {
      token, signal: AbortSignal.timeout(15_000), allowNoContent: true,
      headers: { 'Idempotency-Key': draft.key },
    })
    return data === null ? null : verifiedDeposit(data, draft, status)
  },
}

export const historyApi = {
  details: (token: string, id: number, signal: AbortSignal) =>
    request<Transaction>(`/api/transactions/${id}`, { token, signal })
      .then(checked<Transaction>(tx => balanced(tx) && tx.id === id)),
  list: (token: string, q: HistoryQuery, signal?: AbortSignal) =>
    request<Page<Operation>>('/api/transactions', {
      token, signal, query: { ...q, zone: BROWSER_ZONE },
    }).then(checked<Page<Operation>>(p => Array.isArray(p.content) && p.content.every(validOperation) &&
      count(p.page) && count(p.size) && p.size > 0 && count(p.totalElements) && count(p.totalPages))),
}

export interface ReportQuery { currency: string; from?: string; to?: string }

export const analyticsApi = {
  spending: (token: string, q: ReportQuery, period: Period, signal?: AbortSignal) =>
    request<SpendingPoint[]>('/api/analytics/spending', { token, signal, query: { ...q, period, zone: BROWSER_ZONE } })
      .then(listOf<SpendingPoint>(p => validTime(p.periodStart) && isDecimal(p.total) && count(p.operations))),
  top: (token: string, q: ReportQuery, limit: number, signal?: AbortSignal) =>
    request<TopTransaction[]>('/api/analytics/top-transactions', { token, signal, query: { ...q, limit, zone: BROWSER_ZONE } })
      .then(listOf<TopTransaction>(t => t.rank > 0 && t.transactionId > 0 && t.toAccountId > 0 &&
        isDecimal(t.amount) && validTime(t.createdAt))),
  movingAverage: (token: string, q: ReportQuery, window: number, signal?: AbortSignal) =>
    request<MovingAveragePoint[]>('/api/analytics/moving-average', { token, signal, query: { ...q, window, zone: BROWSER_ZONE } })
      .then(listOf<MovingAveragePoint>(p => validTime(p.day) && isDecimal(p.total) && isDecimal(p.movingAverage))),
  monthly: (token: string, currency: string, months: number, signal?: AbortSignal) =>
    request<MonthlyComparison[]>('/api/analytics/monthly-comparison', { token, signal, query: { currency, months, zone: BROWSER_ZONE } })
      .then(listOf<MonthlyComparison>(p => validTime(p.month) && isDecimal(p.total) &&
        [p.previousTotal, p.change, p.changePercent].every(v => v === null || isDecimal(v)))),
}

export const notificationsApi = {
  latest: (token: string, limit = 5, signal?: AbortSignal) =>
    request<Notification[]>('/api/notifications', { token, signal, query: { limit } }).then(listOf<Notification>(n => n.id > 0 && typeof n.message === 'string' && validTime(n.createdAt))),
}
