import type { Notification } from '../api/types'
import { isDecimal } from './decimal'
import { language } from './i18n'

/** v1 has an English message and event type only. Never guess missing account numbers. */
export function notificationText(item: Notification) {
  if (language() === 'en') return item.message
  const sent = item.type === 'TRANSFER_SENT'
  const match = (sent
    ? /^You sent ([\d.]+) ([A-Z]{3}) from account (\d+) to account (\d+)$/
    : /^You received ([\d.]+) ([A-Z]{3}) on account (\d+)$/).exec(item.message)
  if (!match || !isDecimal(match[1])) return sent ? 'Перевод отправлен' : 'Перевод получен'
  const amount = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 }).format(match[1]) + ' ' + match[2]
  return sent ? `Вы отправили ${amount} со счёта №${match[3]} на счёт №${match[4]}`
    : `Вы получили ${amount} на счёт №${match[3]}`
}
