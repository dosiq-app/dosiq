/**
 * Janelas dos relatórios de adesão em DIAS LOCAIS da usuária.
 *
 * Toda janela é [início, fim) em instantes UTC, com fronteiras na meia-noite local do fuso dela.
 * A meia-noite é resolvida pelo offset do próprio fuso naquele instante (Intl), nunca por offset
 * fixo: horário de verão e fuso fracionário não deslocam o dia.
 */
import { localDateKey, resolveTimeZone } from '../../utils/missedDue'
import { instantToIso } from '../../utils/dateUtils'

export interface ReportWindow {
  startMs: number
  endMs: number
  /** Primeiro e último dia local da janela (`YYYY-MM-DD`, inclusivos). */
  firstDay: string
  lastDay: string
}

export interface LocalReportWindows {
  timeZone: string
  today: string
  yesterday: ReportWindow
  last7Days: ReportWindow
  last28Days: ReportWindow
  previousMonth: ReportWindow & { monthKey: string }
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

const offsetFormatterCache = new Map<string, Intl.DateTimeFormat>()

function offsetFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = offsetFormatterCache.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    offsetFormatterCache.set(timeZone, fmt)
  }
  return fmt
}

/** Offset (ms) do fuso no instante: hora local lida como UTC − instante. */
function zoneOffsetMs(epochMs: number, timeZone: string): number {
  const parts = offsetFormatter(timeZone).formatToParts(epochMs)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - Math.floor(epochMs / 1000) * 1000
}

function parseKey(dayKey: string): { y: number; m: number; d: number } {
  const [y, m, d] = dayKey.split('-').map(Number)
  return { y, m, d }
}

/** Soma dias a uma chave de data (calendário puro, sem fuso). */
export function addDaysToKey(dayKey: string, days: number): string {
  const { y, m, d } = parseKey(dayKey)
  // Calendário puro: meia-noite UTC + N dias, lido de volta em UTC (sem fuso envolvido).
  return instantToIso(Date.UTC(y, m - 1, d) + days * MS_PER_DAY).slice(0, 10)
}

/** Instante UTC da meia-noite local do dia `dayKey` no fuso. */
export function localMidnightMs(dayKey: string, timeZone: string): number {
  const tz = resolveTimeZone(timeZone)
  const { y, m, d } = parseKey(dayKey)
  const guess = Date.UTC(y, m - 1, d)
  const first = guess - zoneOffsetMs(guess, tz)
  const second = guess - zoneOffsetMs(first, tz)
  return second
}

function windowOf(firstDay: string, dayAfterLast: string, timeZone: string): ReportWindow {
  return {
    startMs: localMidnightMs(firstDay, timeZone),
    endMs: localMidnightMs(dayAfterLast, timeZone),
    firstDay,
    lastDay: addDaysToKey(dayAfterLast, -1),
  }
}

/** Ontem, 7 e 28 dias completos até ontem e o mês anterior, no fuso da usuária. */
export function localReportWindows(now: number | Date, timeZone: string | null | undefined): LocalReportWindows {
  const tz = resolveTimeZone(timeZone)
  const nowMs = now instanceof Date ? now.getTime() : now
  const today = localDateKey(nowMs, tz)
  const { y, m } = parseKey(today)
  const thisMonthFirst = `${today.slice(0, 7)}-01`
  const prevY = m === 1 ? y - 1 : y
  const prevM = m === 1 ? 12 : m - 1
  const monthKey = `${prevY}-${String(prevM).padStart(2, '0')}`

  return {
    timeZone: tz,
    today,
    yesterday: windowOf(addDaysToKey(today, -1), today, tz),
    last7Days: windowOf(addDaysToKey(today, -7), today, tz),
    last28Days: windowOf(addDaysToKey(today, -28), today, tz),
    previousMonth: { ...windowOf(`${monthKey}-01`, thisMonthFirst, tz), monthKey },
  }
}

const timeFormatterCache = new Map<string, Intl.DateTimeFormat>()

/** Hora local `HH:MM` do instante no fuso. */
export function localTimeOfDay(epochMs: number, timeZone: string | null | undefined): string {
  const tz = resolveTimeZone(timeZone)
  let fmt = timeFormatterCache.get(tz)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })
    timeFormatterCache.set(tz, fmt)
  }
  const parts = fmt.formatToParts(epochMs)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return `${get('hour')}:${get('minute')}`
}
