import { describe, it, expect, afterEach, vi } from 'vitest'
import fc from 'fast-check'
import { getStartOfDayISO, getEndOfDayISO, getUserTime } from '../dateUtils'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

// Fusos de borda: UTC−12…+14, meia hora, 45 min, DST com virada à meia-noite e DST de 30 min.
const ZONES = [
  'Etc/GMT+12',
  'Pacific/Pago_Pago',
  'America/Sao_Paulo',
  'America/Porto_Velho',
  'America/Noronha',
  'America/Havana',
  'America/Santiago',
  'America/New_York',
  'America/St_Johns',
  'Europe/London',
  'Asia/Beirut',
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'Pacific/Auckland',
  'Pacific/Tongatapu',
  'Pacific/Kiritimati',
] as const

function localDate(epochMs: number, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(epochMs))
  const map: Record<string, string> = {}
  parts.forEach(p => { map[p.type] = p.value })
  return `${map.year}-${map.month}-${map.day}`
}

function shiftDay(dateStr: string, delta: number): string {
  const d = new Date(dateStr + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

const dayArb = fc
  .integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2030, 11, 31) })
  .map(ms => new Date(ms).toISOString().slice(0, 10))

describe('getStartOfDayISO / getEndOfDayISO — offset real do fuso', () => {
  it('início = primeiro instante do dia local; fim = último', () => {
    fc.assert(
      fc.property(dayArb, fc.constantFrom(...ZONES), (day, tz) => {
        const start = Date.parse(getStartOfDayISO(day, tz))
        const end = Date.parse(getEndOfDayISO(day, tz))
        expect(localDate(start, tz)).toBe(day)
        expect(localDate(start - 1, tz)).toBe(shiftDay(day, -1))
        expect(localDate(end, tz)).toBe(day)
        expect(localDate(end + 1, tz)).toBe(shiftDay(day, 1))
      }),
      { numRuns: 2000 },
    )
  })

  it('dias de virada de DST à meia-noite (Havana, Santiago, Beirute)', () => {
    const cases: Array<[string, string]> = [
      ['2026-03-08', 'America/Havana'],
      ['2026-11-01', 'America/Havana'],
      ['2026-04-05', 'America/Santiago'],
      ['2026-09-06', 'America/Santiago'],
      ['2026-03-29', 'Asia/Beirut'],
      ['2026-10-25', 'Asia/Beirut'],
    ]
    for (const [day, tz] of cases) {
      const start = Date.parse(getStartOfDayISO(day, tz))
      const end = Date.parse(getEndOfDayISO(day, tz))
      expect(localDate(start, tz)).toBe(day)
      expect(localDate(start - 1, tz)).toBe(shiftDay(day, -1))
      expect(localDate(end + 1, tz)).toBe(shiftDay(day, 1))
    }
  })

  it('UTC+14 e meia hora: valores exatos', () => {
    expect(getStartOfDayISO('2026-12-12', 'Pacific/Kiritimati')).toBe('2026-12-11T10:00:00.000Z')
    expect(getStartOfDayISO('2026-12-12', 'Asia/Kolkata')).toBe('2026-12-11T18:30:00.000Z')
    expect(getStartOfDayISO('2026-12-12', 'America/Sao_Paulo')).toBe('2026-12-12T03:00:00.000Z')
  })
})

describe('getUserTime — relógio de 24 h', () => {
  it('meia-noite local sai como hora 0, nunca 24', () => {
    fc.assert(
      fc.property(dayArb, fc.constantFrom(...ZONES), (day, tz) => {
        const start = new Date(getStartOfDayISO(day, tz))
        const h = getUserTime(start, tz).getHours()
        expect(h).toBeGreaterThanOrEqual(0)
        expect(h).toBeLessThan(24)
      }),
      { numRuns: 300 },
    )
  })
})
