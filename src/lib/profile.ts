import type { UserResponse } from '../api/types'
import { localize } from './i18n'

export const isDemoMailbox = (email: string) => /@demo\.esep\.invalid$/i.test(email)

export function profileName(user: UserResponse) {
  const display = user.displayName?.trim()
  if (display && !isDemoMailbox(display)) return display
  if (isDemoMailbox(user.email)) return localize('Demo user', 'Тестовый профиль')
  const name = user.email.split('@')[0].split(/[._-]/)[0]
  return name.charAt(0).toUpperCase() + name.slice(1)
}
