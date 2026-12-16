import { API_URL } from '../api/client'
import type { DepositDraft } from '../api/esep'
import { validateAmount } from './format'

const slot = (userId: number) => `esep.deposit.v1:${API_URL}:${userId}`

export function readDeposit(userId: number): DepositDraft | null {
  const raw = sessionStorage.getItem(slot(userId))
  if (raw === null) return null
  const item: DepositDraft = JSON.parse(raw)
  if (!item || typeof item.key !== 'string' || !/^[a-f0-9-]{36}$/.test(item.key) ||
      !Number.isSafeInteger(item.accountId) || item.accountId <= 0 ||
      typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency) ||
      typeof item.amount !== 'string' || item.amount !== item.amount.trim() || validateAmount(item.amount)) {
    throw new Error('Invalid saved deposit')
  }
  return item
}

export function storeDeposit(userId: number, draft: DepositDraft) {
  const pending = readDeposit(userId)
  if (pending && (pending.key !== draft.key || pending.accountId !== draft.accountId ||
    pending.amount !== draft.amount || pending.currency !== draft.currency)) {
    throw new Error('Review the pending deposit first')
  }
  sessionStorage.setItem(slot(userId), JSON.stringify(draft))
}

export function clearDeposit(userId: number, key: string) {
  if (readDeposit(userId)?.key === key) sessionStorage.removeItem(slot(userId))
}

export function savedDeposit(userId: number) {
  try {
    return { pending: readDeposit(userId), blocked: false }
  } catch {
    return { pending: null, blocked: true }
  }
}
