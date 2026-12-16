import { tr, localize } from './i18n'
import { ApiError } from '../api/client'

/** Human messages per backend error code; the UI never parses the backend's English "detail" text. */
const messages = (): Record<string, string> => ({
  NETWORK_ERROR: tr("Cannot reach the server. Check your connection or that the API is running."),
  INVALID_CREDENTIALS: tr("Wrong email or password."),
  UNAUTHORIZED: tr("Your session has expired. Please sign in again."),
  FORBIDDEN: tr("You do not have permission to do this."),
  EMAIL_ALREADY_REGISTERED: tr("This email is already registered. Try signing in."),
  DUPLICATE_ACCOUNT: tr("You already have an active account in this currency."),
  INSUFFICIENT_FUNDS: tr("Not enough money on the account."),
  ACCOUNT_CLOSED: tr("This account is closed."),
  ACCOUNT_NOT_EMPTY: tr("Only an account with a zero balance can be closed."),
  SAME_ACCOUNT_TRANSFER: tr("Choose a different recipient account."),
  CURRENCY_MISMATCH: tr("Both accounts must be in the same currency."),
  UNSUPPORTED_CURRENCY: tr("This currency is not supported."),
  SYSTEM_ACCOUNT_OPERATION: tr("This account cannot be used for transfers."),
  INVALID_AMOUNT: tr("Enter a positive amount with up to 4 decimals."),
  IDEMPOTENCY_KEY_REUSED: tr("The key belongs to another request. Check your history before continuing."),
  CONCURRENT_MODIFICATION: tr("The account was busy. Please try again."),
  RESOURCE_NOT_FOUND: tr("Not found. Check the account number."),
  VALIDATION_FAILED: tr("Please fix the highlighted fields."),
  RATE_LIMITED: tr("Too many attempts. Please wait a minute and try again."),
  INTERNAL_ERROR: tr("Something went wrong on the server. Please try again."),
  INVALID_RESPONSE: localize("Invalid server response. Check the operation status.", "Некорректный ответ сервера. Проверьте статус операции."),
})

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return localize('The request timed out. Please try again.', 'Сервис не ответил вовремя. Повторите запрос.')
  }
  if (error instanceof ApiError) {
    return messages()[error.code] ?? localize("Request failed", "Ошибка запроса") + " (HTTP " + error.status + ")"
  }
  return tr("Unexpected error. Please try again.")
}
