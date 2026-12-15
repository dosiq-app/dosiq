import { getUserTime, parseISO } from '@dosiq/core'

/** Instante ISO → "HH:MM" no fuso dado; null se o instante faltar ou for inválido. */
export function instantToClock(iso: string | null | undefined, tz: string): string | null {
  if (!iso) return null
  const at = parseISO(iso)
  if (Number.isNaN(at.getTime())) return null
  const local = getUserTime(at, tz)
  return `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`
}
