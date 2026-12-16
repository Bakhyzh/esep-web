import { API_URL } from '../api/client'
import type { TransferDraft } from '../api/esep'
import { validateAmount } from './format'

export interface PendingTransfer extends TransferDraft { key: string }

const slot = (userId: number) => 'esep.pending.v1:' + API_URL + ':' + userId
const validId = (id: number) => Number.isSafeInteger(id) && id > 0

// One unresolved transfer per tab and authenticated profile. Never persist credentials.
export function readPending(userId: number): PendingTransfer | null {
  const raw = sessionStorage.getItem(slot(userId))
  if (raw === null) return null
  const item: PendingTransfer = JSON.parse(raw)
  if (!item || typeof item.key !== 'string' || !/^[a-f0-9-]{36}$/.test(item.key) ||
      !validId(item.fromAccountId) || !validId(item.toAccountId) ||
      typeof item.amount !== 'string' || validateAmount(item.amount) !== null) {
    throw new Error('Invalid saved transfer')
  }
  return item
}

export function savePending(userId: number, item: PendingTransfer) {
  const old = readPending(userId)
  if (old && (old.key !== item.key || old.amount !== item.amount ||
      old.fromAccountId !== item.fromAccountId || old.toAccountId !== item.toAccountId)) {
    throw new Error('Another transfer needs review')
  }
  sessionStorage.setItem(slot(userId), JSON.stringify(item))
}

export function clearPending(userId: number, key: string) {
  if (readPending(userId)?.key === key) sessionStorage.removeItem(slot(userId))
}

export function pendingState(userId: number) {
  try {
    return { item: readPending(userId), blocked: false }
  } catch {
    return { item: null, blocked: true }
  }
}
