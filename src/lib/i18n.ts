import { useSyncExternalStore } from 'react'
import { messages } from './messages'

export type Language = 'en' | 'ru'
const key = 'esep.language'
const listeners = new Set<() => void>()
let current: Language = 'en'
try {
  if (localStorage.getItem(key) === 'ru') current = 'ru'
} catch { /* Storage is optional for navigation. */ }

function updateDocument() {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = current
    document.title = localize('Esep · Accounts and transfers', 'Esep · Счета и переводы')
  }
}
updateDocument()

export const language = () => current
export const locale = () => current === 'ru' ? 'ru-RU' : 'en-US'

export function selectLanguage(next: Language) {
  current = next
  try { localStorage.setItem(key, next) } catch { /* Use the in-memory selection. */ }
  updateDocument()
  listeners.forEach(notify => notify())
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

export const useLanguage = () => useSyncExternalStore(subscribe, language)
export function localize(en: string, ru: string): string {
  return current === 'ru' ? ru : en
}
export function tr(key: keyof typeof messages): string {
  return localize(key, messages[key])
}
