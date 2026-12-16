import { isDecimal } from '../lib/decimal'
import type { ProblemDetail } from './types'

export const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8081').replace(/\/$/, '')

/** A failed API call. `code` is the backend's stable error code, or NETWORK_ERROR / UNKNOWN. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors: Record<string, string>

  constructor(status: number, code: string, message: string, fieldErrors: Record<string, string> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
  }

  /** Worth retrying with the SAME idempotency key: the server may or may not have done the work. */
  get isRetryable(): boolean {
    return this.status === 0 || this.code === 'INVALID_RESPONSE' || this.status === 408 || this.status === 429 || this.status >= 500 || this.code === 'CONCURRENT_MODIFICATION'
  }
}

export function toApiError(status: number, body: ProblemDetail | null): ApiError {
  const fieldErrors: Record<string, string> = {}
  for (const error of Array.isArray(body?.errors) ? body.errors : []) {
    if (typeof error?.field !== 'string' || typeof error.message !== 'string') continue
    fieldErrors[error.field] ??= error.message   // first message per field is enough for a form
  }
  const message = typeof body?.detail === 'string' ? body.detail : body?.title
  return new ApiError(status, typeof body?.code === 'string' ? body.code : 'UNKNOWN',
    typeof message === 'string' ? message : 'HTTP ' + status, fieldErrors)
}

let accessTokenProvider: (() => Promise<string>) | null = null
export function setAccessTokenProvider(provider: (() => Promise<string>) | null) {
  accessTokenProvider = provider
}

let unauthorizedHandler: (() => void) | null = null

/** The auth layer registers a callback: any 401 on an authenticated request means the session is over. */
export function onUnauthorized(handler: (() => void) | null) {
  unauthorizedHandler = handler
}

export interface RequestOptions {
  method?: 'GET' | 'POST'
  token?: string | null
  body?: unknown
  query?: Record<string, string | number | undefined | null>
  headers?: Record<string, string>
  allowNoContent?: boolean
  signal?: AbortSignal
}

export interface ApiResponse<T> { data: T; status: number; headers: Headers }

export async function request<T>(path: string, options: RequestOptions = {}): Promise<ApiResponse<T>> {
  const url = new URL(API_URL + path)
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value))
    }
  }
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.token) {
    headers.Authorization = `Bearer ${accessTokenProvider ? await accessTokenProvider() : options.token}`
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server')
  }

  if (response.status === 401 && options.token) unauthorizedHandler?.()
  if (options.allowNoContent && response.status === 204) {
    return { data: null as T, status: response.status, headers: response.headers }
  }
  let json: unknown
  try {
    json = JSON.parse(await response.text(), response.ok ? exactValues : undefined)
    if (!json || typeof json !== 'object') throw new Error()
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (!response.ok) throw toApiError(response.status, null)
    throw invalidResponse(response.status)
  }
  if (!response.ok) throw toApiError(response.status, json as ProblemDetail)
  return { data: json as T, status: response.status, headers: response.headers }
}

export const invalidResponse = (status: number) =>
  new ApiError(status, 'INVALID_RESPONSE', 'Cannot verify the server response. Check the operation status.')

const decimals = new Set(['balance', 'amount', 'total', 'previousTotal', 'movingAverage', 'change', 'changePercent'])

// Legacy numeric JSON is safe only when the parser supplies the original source token.
function exactValues(key: string, value: unknown, context?: { source?: string }): unknown {
  if (decimals.has(key)) {
    if (value === null && ['change', 'changePercent', 'previousTotal'].includes(key)) return null
    const exact = typeof value === 'number' ? context?.source : value
    if (!isDecimal(exact)) throw new Error('Invalid decimal')
    return exact
  }
  if ((key === 'id' || key.endsWith('Id')) && value !== null && !Number.isSafeInteger(value)) {
    throw new Error('Invalid identifier')
  }
  return value
}
