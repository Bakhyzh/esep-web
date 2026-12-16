import { accountsApi, analyticsApi, historyApi, notificationsApi, transfersApi } from './esep'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, onUnauthorized, request, setAccessTokenProvider, toApiError } from './client'

afterEach(() => {
  vi.unstubAllGlobals()
  onUnauthorized(null)
  setAccessTokenProvider(null)
})

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers })))
}

describe('toApiError', () => {
  it('maps the backend problem+json: code, message and the first error per field', () => {
    const error = toApiError(400, {
      code: 'VALIDATION_FAILED',
      detail: 'Request has invalid fields',
      errors: [
        { field: 'amount', message: 'must be greater than 0' },
        { field: 'amount', message: 'numeric value out of bounds' },
        { field: 'toAccountId', message: 'must not be null' },
      ],
    })
    expect(error.code).toBe('VALIDATION_FAILED')
    expect(error.message).toBe('Request has invalid fields')
    expect(error.fieldErrors).toEqual({ amount: 'must be greater than 0', toAccountId: 'must not be null' })
  })
})

describe('request', () => {
  it('sends the bearer token and returns data with headers', async () => {
    respond(200, { id: 1 }, { 'Idempotent-Replayed': 'true' })

    const response = await request<{ id: number }>('/api/x', { token: 'abc', method: 'POST', body: { a: 1 } })

    const init = vi.mocked(fetch).mock.calls[0][1] ?? {}
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer abc')
    expect(response.data.id).toBe(1)
    expect(response.headers.get('Idempotent-Replayed')).toBe('true')
  })

  it('reports a 401 on an authenticated call to the session handler', async () => {
    respond(401, { code: 'UNAUTHORIZED' })
    const handler = vi.fn()
    onUnauthorized(handler)

    await expect(request('/api/accounts', { token: 'expired' })).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(handler).toHaveBeenCalledOnce()
  })

  it('does not treat a failed login (no token) as an expired session', async () => {
    respond(401, { code: 'INVALID_CREDENTIALS' })
    const handler = vi.fn()
    onUnauthorized(handler)

    await expect(request('/api/auth/login', { method: 'POST', body: {} })).rejects.toBeInstanceOf(ApiError)
    expect(handler).not.toHaveBeenCalled()
  })

  it('turns a network failure into a retryable NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))

    const error: unknown = await request('/api/transfers', { method: 'POST', token: 't' }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('NETWORK_ERROR')
    expect((error as ApiError).isRetryable).toBe(true)
  })

  it('does not mark a business error as retryable', () => {
    expect(toApiError(422, { code: 'INSUFFICIENT_FUNDS' }).isRetryable).toBe(false)
    expect(toApiError(409, { code: 'CONCURRENT_MODIFICATION' }).isRetryable).toBe(true)
  })
})


describe('OIDC access token provider', () => {
  it('uses the refreshed token and preserves the financial idempotency key', async () => {
    respond(201, { id: 123 })
    setAccessTokenProvider(async () => 'fresh-access-token')
    await request('/api/transfers', { token: 'expired-token', method: 'POST', body: {}, headers: { 'Idempotency-Key': 'stable-key' } })
    const headers = vi.mocked(fetch).mock.calls[0][1]?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer fresh-access-token')
    expect(headers['Idempotency-Key']).toBe('stable-key')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('never sends or retries a financial write if session refresh fails', async () => {
    respond(201, {})
    setAccessTokenProvider(async () => { throw new Error('Session expired') })
    await expect(request('/api/transfers', { token: 'expired-token', method: 'POST', body: {} })).rejects.toThrow('Session expired')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('response integrity', () => {
  it.each(['<html>Bad gateway</html>', '', 'null', '{"balance":"0.00001"}', '{"id":9007199254740993}'])(
    'rejects a successful but unusable response %s', async text => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(text)))
      await expect(request('/api/x')).rejects.toMatchObject({ code: 'INVALID_RESPONSE', isRetryable: true })
    })
  it('reads the original legacy decimal token including the last digit', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"balance":999999999999999.9999}')))
    expect((await request('/api/x')).data).toEqual({ balance: '999999999999999.9999' })
  })
  it('retains the HTTP status when a proxy returns HTML', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 503 })))
    await expect(request('/api/x')).rejects.toMatchObject({ status: 503, isRetryable: true })
  })
  it('recognizes a missing result only for an explicit 204', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
    expect((await request('/api/x', { allowNoContent: true })).data).toBeNull()
    await expect(request('/api/x')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })
})

describe('response contracts', () => {
  it('rejects malformed pages, empty account objects and incomplete reports', async () => {
    respond(200, {})
    await expect(accountsApi.create('t', 'KZT')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    await expect(notificationsApi.latest('t')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    await expect(historyApi.list('t', { page: 0, size: 20 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    respond(200, [{ periodStart: '2026-01-01', operations: 1 }])
    await expect(analyticsApi.spending('t', { currency: 'KZT' }, 'DAY')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })
  it('refuses a completed operation whose credit differs from the saved transfer', async () => {
    respond(200, { id: 7, type: 'TRANSFER', status: 'COMPLETED', entries: [
      { accountId: 1, direction: 'DEBIT', amount: '20.1234' },
      { accountId: 2, direction: 'CREDIT', amount: '20.1235' },
    ] })
    await expect(transfersApi.lookup('t', 'stable', { fromAccountId: 1, toAccountId: 2, amount: '20.1234' }))
      .rejects.toMatchObject({ code: 'INVALID_RESPONSE', isRetryable: true })
  })
})
