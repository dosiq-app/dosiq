import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { MISSED_DEFAULT_TIME_ZONE, isMissedDue, localDateKey, resolveTimeZone } from '../missedDue'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

const SP = 'America/Sao_Paulo'
// 2026-12-06 em SP (UTC-3): 00:30 local = 03:30Z
const TODAY_0030_SP = '2026-12-06T03:30:00Z'
const YESTERDAY_2330_SP = '2026-12-06T02:30:00Z' // 05/12 23:30 local
const AT_0300_SP = '2026-12-06T06:00:00Z'
const AT_0900_SP = '2026-12-06T12:00:00Z'

describe('resolveTimeZone', () => {
  it('nulo, vazio ou inválido caem em São Paulo', () => {
    expect(resolveTimeZone(null)).toBe(MISSED_DEFAULT_TIME_ZONE)
    expect(resolveTimeZone('')).toBe(MISSED_DEFAULT_TIME_ZONE)
    expect(resolveTimeZone('Foo/Bar')).toBe(MISSED_DEFAULT_TIME_ZONE)
    expect(resolveTimeZone('America/Manaus')).toBe('America/Manaus')
  })
})

describe('localDateKey', () => {
  it('usa o dia do fuso, não o dia UTC', () => {
    expect(localDateKey(Date.parse('2026-12-06T02:30:00Z'), SP)).toBe('2026-12-05')
    expect(localDateKey(Date.parse('2026-12-06T02:30:00Z'), 'UTC')).toBe('2026-12-06')
  })
})

describe('isMissedDue', () => {
  it('00:30 de hoje continua pendente às 03:00 e às 09:00 (AC-2.1)', () => {
    for (const now of [AT_0300_SP, AT_0900_SP]) {
      expect(isMissedDue({ scheduledFor: TODAY_0030_SP, toleranceMinutes: 120, timeZone: SP, now })).toBe(false)
    }
  })

  it('23:30 de ontem vira missed às 03:00 (AC-2.2)', () => {
    expect(isMissedDue({ scheduledFor: YESTERDAY_2330_SP, toleranceMinutes: 120, timeZone: SP, now: AT_0300_SP })).toBe(true)
  })

  it('23:30 de ontem com tolerância ainda aberta não vira missed à 00:30', () => {
    expect(isMissedDue({ scheduledFor: YESTERDAY_2330_SP, toleranceMinutes: 120, timeZone: SP, now: TODAY_0030_SP })).toBe(false)
  })

  it('o limite "ontem" é do fuso da usuária (AC-2.4)', () => {
    // Lisboa (UTC+0 em dez): 05/12 23:00 local = 05/12 23:00Z. Às 06/12 06:00Z já é outro dia em Lisboa.
    expect(isMissedDue({ scheduledFor: '2026-12-05T23:00:00Z', toleranceMinutes: 60, timeZone: 'Europe/Lisbon', now: '2026-12-06T06:00:00Z' })).toBe(true)
    // Mesmo instante em Manaus (UTC-4): agendada 05/12 19:00 local, agora 06/12 02:00 local ⇒ dia virou.
    expect(isMissedDue({ scheduledFor: '2026-12-05T23:00:00Z', toleranceMinutes: 60, timeZone: 'America/Manaus', now: '2026-12-06T06:00:00Z' })).toBe(true)
    // Agendada 06/12 01:00Z = 05/12 21:00 em Manaus; agora 06/12 03:00Z = 05/12 23:00 em Manaus ⇒ mesmo dia.
    expect(isMissedDue({ scheduledFor: '2026-12-06T01:00:00Z', toleranceMinutes: 60, timeZone: 'America/Manaus', now: '2026-12-06T03:00:00Z' })).toBe(false)
    // O mesmo par em UTC fecharia (dia UTC virou às 00:00Z) — prova que não usa o dia do servidor.
    expect(isMissedDue({ scheduledFor: '2026-12-05T23:30:00Z', toleranceMinutes: 30, timeZone: SP, now: '2026-12-06T01:00:00Z' })).toBe(false)
  })

  it('cadência longa: vale o maior entre fim do dia e fim da tolerância (AC-2.3)', () => {
    const sched = '2026-12-01T12:00:00Z'
    const tolEnd = Date.parse(sched) + 5040 * 60 * 1000
    expect(isMissedDue({ scheduledFor: sched, toleranceMinutes: 5040, timeZone: SP, now: new Date(tolEnd - 60_000) })).toBe(false)
    expect(isMissedDue({ scheduledFor: sched, toleranceMinutes: 5040, timeZone: SP, now: new Date(tolEnd + 60_000) })).toBe(true)
  })

  it('no instante exato do fim da tolerância ainda não fecha (estrito)', () => {
    const sched = '2026-12-04T12:00:00Z'
    const tolEnd = new Date(Date.parse(sched) + 5040 * 60 * 1000)
    expect(isMissedDue({ scheduledFor: sched, toleranceMinutes: 5040, timeZone: SP, now: tolEnd })).toBe(false)
  })

  it('tolerância nula usa 120 min; negativa vale 0', () => {
    const sched = '2026-12-06T02:30:00Z' // 05/12 23:30 SP
    expect(isMissedDue({ scheduledFor: sched, toleranceMinutes: null, timeZone: SP, now: '2026-12-06T04:00:00Z' })).toBe(false)
    expect(isMissedDue({ scheduledFor: sched, toleranceMinutes: null, timeZone: SP, now: '2026-12-06T04:31:00Z' })).toBe(true)
    expect(isMissedDue({ scheduledFor: sched, toleranceMinutes: -50, timeZone: SP, now: '2026-12-06T03:01:00Z' })).toBe(true)
  })

  it('fuso inválido cai em São Paulo; data inválida nunca fecha', () => {
    expect(isMissedDue({ scheduledFor: YESTERDAY_2330_SP, toleranceMinutes: 120, timeZone: 'Foo/Bar', now: AT_0300_SP })).toBe(true)
    expect(isMissedDue({ scheduledFor: 'lixo', toleranceMinutes: 120, timeZone: SP, now: AT_0300_SP })).toBe(false)
  })

  it('INV-1: nenhuma dose do dia local corrente vira missed (propriedade)', () => {
    const zones = [SP, 'America/Manaus', 'America/Noronha', 'Europe/Lisbon', 'Asia/Kolkata', 'America/New_York', 'UTC']
    const base = Date.UTC(2026, 0, 1)
    fc.assert(
      fc.property(
        fc.constantFrom(...zones),
        fc.integer({ min: 0, max: 400 * 24 * 60 }),
        fc.integer({ min: 0, max: 24 * 60 }),
        fc.integer({ min: 0, max: 10080 }),
        (tz, schedMin, deltaMin, tol) => {
          const schedMs = base + schedMin * 60_000
          const nowMs = schedMs + deltaMin * 60_000
          const due = isMissedDue({ scheduledFor: new Date(schedMs), toleranceMinutes: tol, timeZone: tz, now: new Date(nowMs) })
          if (localDateKey(nowMs, tz) === localDateKey(schedMs, tz)) return due === false
          if (nowMs <= schedMs + tol * 60_000) return due === false
          return due === true
        },
      ),
      { numRuns: 500 },
    )
  })
})
