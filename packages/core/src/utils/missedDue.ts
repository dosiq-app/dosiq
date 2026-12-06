/**
 * missedDue — quando uma dose `pending` vira `missed`.
 *
 * Regra: a dose fecha só quando o DIA LOCAL da usuária em que ela estava agendada terminou
 * E a tolerância dela expirou (vale o que vier por último). A tolerância continua sendo o corte
 * visual do app (`classifyDose`) e a âncora do registro; ela sozinha não fecha a dose.
 *
 * O dia é comparado por chave de data no fuso (`YYYY-MM-DD` via Intl), nunca por aritmética de
 * offset: imune a horário de verão e a fuso com offset fracionário.
 */

export const MISSED_DEFAULT_TIME_ZONE = 'America/Sao_Paulo'

const DEFAULT_TOLERANCE_MINUTES = 120
const MS_PER_MINUTE = 60 * 1000

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    formatterCache.set(timeZone, fmt)
  }
  return fmt
}

/** Fuso IANA válido ou São Paulo (nulo, vazio ou desconhecido pelo runtime). */
export function resolveTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone) return MISSED_DEFAULT_TIME_ZONE
  try {
    formatterFor(timeZone)
    return timeZone
  } catch {
    return MISSED_DEFAULT_TIME_ZONE
  }
}

/** Data local (`YYYY-MM-DD`) do instante no fuso. */
export function localDateKey(epochMs: number, timeZone: string): string {
  const parts = formatterFor(resolveTimeZone(timeZone)).formatToParts(epochMs)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

function toMs(value: string | number | Date): number {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  return Date.parse(value)
}

export interface MissedDueInput {
  scheduledFor: string | number | Date
  toleranceMinutes: number | null | undefined
  timeZone: string | null | undefined
  now: string | number | Date
}

/** true ⇔ o dia local do agendamento terminou E `now` passou de `scheduledFor + tolerância`. */
export function isMissedDue({ scheduledFor, toleranceMinutes, timeZone, now }: MissedDueInput): boolean {
  const schedMs = toMs(scheduledFor)
  const nowMs = toMs(now)
  if (!Number.isFinite(schedMs) || !Number.isFinite(nowMs)) return false

  const tolMinutes = Math.max(0, toleranceMinutes ?? DEFAULT_TOLERANCE_MINUTES)
  if (nowMs <= schedMs + tolMinutes * MS_PER_MINUTE) return false

  const tz = resolveTimeZone(timeZone)
  return localDateKey(nowMs, tz) > localDateKey(schedMs, tz)
}
