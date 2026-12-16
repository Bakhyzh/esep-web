import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { depositsApi, verifiedDeposit } from '../api/esep'
import type { Transaction } from '../api/types'
import { clearDeposit, readDeposit, savedDeposit, storeDeposit } from './pendingDeposit'
import { formatDateTime, formatMoney, groupDigits, validateAmount } from './format'
import { selectLanguage, tr } from './i18n'
import { notificationText } from './notifications'
import { isDemoMailbox, profileName } from './profile'

afterEach(() => { selectLanguage('en'); vi.unstubAllGlobals() })

describe('operator deposits', () => {
  const draft = { key: crypto.randomUUID(), accountId: 77, currency: 'KZT', amount: '999999999999999.9999' } as const
  const tx: Transaction = {
    id: 42, type: 'DEPOSIT', createdAt: '2026-01-10T12:30:00Z', status: 'COMPLETED',
    entries: [{ accountId: 77, direction: 'CREDIT', amount: draft.amount },
      { accountId: 1, direction: 'DEBIT', amount: draft.amount }],
  }
  const storage = new Map<string, string>()
  beforeEach(() => {
    storage.clear()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, value: string) => storage.set(k, value),
      removeItem: (k: string) => storage.delete(k),
    })
  })

  it('preserves the exact pending request until the matching key is resolved', () => {
    storeDeposit(5, draft)
    expect(readDeposit(5)).toEqual(draft)
    expect(readDeposit(6)).toBeNull()
    for (const change of [{ key: crypto.randomUUID() }, { accountId: 3 }, { amount: '0.0001' }, { currency: 'EUR' }]) {
      expect(() => storeDeposit(5, { ...draft, ...change })).toThrow()
    }
    clearDeposit(5, crypto.randomUUID())
    expect(readDeposit(5)).toEqual(draft)
    clearDeposit(5, draft.key)
    expect(readDeposit(5)).toBeNull()
  })

  it('blocks on unreadable data and unavailable storage', () => {
    storeDeposit(5, draft)
    for (const key of storage.keys()) storage.set(key, '{')
    expect(savedDeposit(5).blocked).toBe(true)
    vi.stubGlobal('sessionStorage', undefined)
    expect(savedDeposit(5).blocked).toBe(true)
    expect(() => storeDeposit(5, draft)).toThrow()
  })

  it('sends a decimal string and uses the same key for 204 lookup and replay', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(tx))
    vi.stubGlobal('fetch', fetch)
    expect(await depositsApi.lookup('test', draft)).toBeNull()
    expect(await depositsApi.submit('test', draft)).toEqual(tx)
    for (const [, options] of fetch.mock.calls) expect(options.headers['Idempotency-Key']).toBe(draft.key)
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ accountId: 77, amount: draft.amount })
  })

  it('rejects a different recipient, a transfer or postings off by one ten-thousandth', () => {
    expect(verifiedDeposit(tx, draft, 200)).toEqual(tx)
    expect(() => verifiedDeposit(tx, { ...draft, accountId: 78 }, 200)).toThrow()
    expect(() => verifiedDeposit({ ...tx, type: 'TRANSFER' }, draft, 200)).toThrow()
    const entries = [tx.entries[0], { ...tx.entries[1], amount: '999999999999999.9998' as const }]
    expect(() => verifiedDeposit({ ...tx, entries }, draft, 200)).toThrow()
  })
})

it('updates dates, notifications and exact money on language change', () => {
  const date = '2026-12-14T13:00:00Z'
  const message = 'You sent 12.3456 KZT from account 4 to account 6'
  expect(formatMoney('999999999999999.9999', 'KZT')).toContain('999,999,999,999,999.9999')
  expect(formatDateTime(date)).toContain('Dec')
  selectLanguage('ru')
  expect(groupDigits('1234.5678')).toBe('1\u2009234,5678')
  expect(tr('Open account')).toBe('Открыть счёт')
  expect(formatDateTime(date)).toContain('дек')
  expect(formatMoney('999999999999999.9999', 'KZT').replace(/\s/g, '')).toContain('999999999999999,9999')
  expect(notificationText({ id: 2, type: 'TRANSFER_SENT', message, createdAt: date })).toContain('12,3456 KZT')
  expect(validateAmount('0.00001')).not.toBeNull()
})

it('never uses a test inbox as a personal display name', () => {
  const user = { id: 3, role: 'USER' as const, email: 'box@demo.esep.invalid', createdAt: '' }
  expect(isDemoMailbox('alice@example.invalid')).toBe(false)
  expect(profileName({ ...user, displayName: 'Dana' })).toBe('Dana')
  expect(profileName(user)).toBe('Demo user')
})
