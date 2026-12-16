import type { Decimal } from '../api/types'

const SCALE = 4
const UNIT = 10n ** BigInt(SCALE)

export function isDecimal(value: unknown): value is Decimal {
  return typeof value === 'string' && /^-?\d+(?:\.\d{1,4})?$/.test(value)
}

export function toUnits(text: string): bigint {
  if (!isDecimal(text)) throw new RangeError('Invalid decimal amount')
  const negative = text.startsWith('-')
  const [int, frac = ''] = text.replace('-', '').split('.')
  const units = BigInt(int) * UNIT + BigInt((frac + '0'.repeat(SCALE)).slice(0, SCALE))
  return negative ? -units : units
}

/** 1205000n -> "120.5000" */
export function unitsToDecimal(units: bigint): `${number}` {
  const negative = units < 0n
  const abs = negative ? -units : units
  const int = abs / UNIT
  const frac = String(abs % UNIT).padStart(SCALE, '0')
  return `${negative ? '-' : ''}${int}.${frac}` as `${number}`
}

/** Exact sum of API amounts as a decimal string (Intl.NumberFormat formats it without a float). */
export function sumAmounts(values: readonly Decimal[]): `${number}` {
  return unitsToDecimal(values.reduce((sum, value) => sum + toUnits(value), 0n))
}

/** Non-negative spending per operation, rounded half up once to 0.0001. */
export function average(total: Decimal, count: number): Decimal {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('Invalid count')
  const divisor = BigInt(count)
  return unitsToDecimal((toUnits(total) + divisor / 2n) / divisor)
}
