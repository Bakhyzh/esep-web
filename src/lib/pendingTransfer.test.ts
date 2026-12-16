import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearPending, pendingState, readPending, savePending } from './pendingTransfer'

describe('transfer recovery', () => {
  const draft = { fromAccountId: 1, toAccountId: 2, amount: '999999999999999.9999', key: crypto.randomUUID() }
  const values = new Map<string, string>()
  beforeEach(() => {
    values.clear()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('restores the original exact payload only for the same authenticated profile', () => {
    savePending(7, draft)
    expect(readPending(7)).toEqual(draft)
    expect(readPending(8)).toBeNull()
    expect(() => savePending(7, { ...draft, amount: '1' })).toThrow()
    clearPending(7, crypto.randomUUID())
    expect(readPending(7)).toEqual(draft)
    clearPending(7, draft.key)
    expect(readPending(7)).toBeNull()
  })

  it('fails closed on corrupt storage or blocked writes', () => {
    savePending(7, draft)
    for (const k of values.keys()) values.set(k, '{')
    expect(pendingState(7).blocked).toBe(true)
    vi.stubGlobal('sessionStorage', undefined)
    expect(pendingState(7).blocked).toBe(true)
    expect(() => savePending(7, draft)).toThrow()
  })
})
