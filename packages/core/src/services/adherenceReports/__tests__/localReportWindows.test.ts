import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDaysToKey, localMidnightMs, localReportWindows } from '../localReportWindows'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

describe('localMidnightMs', () => {
  it('SP (UTC−3): meia-noite local = 03:00Z', () => {
    expect(new Date(localMidnightMs('2026-12-05', 'America/Sao_Paulo')).toISOString()).toBe('2026-12-05T03:00:00.000Z')
  })
  it('Manaus (UTC−4): meia-noite local = 04:00Z', () => {
    expect(new Date(localMidnightMs('2026-12-05', 'America/Manaus')).toISOString()).toBe('2026-12-05T04:00:00.000Z')
  })
  it('Lisboa no inverno (UTC+0) e no verão (UTC+1)', () => {
    expect(new Date(localMidnightMs('2026-12-05', 'Europe/Lisbon')).toISOString()).toBe('2026-12-05T00:00:00.000Z')
    expect(new Date(localMidnightMs('2026-07-05', 'Europe/Lisbon')).toISOString()).toBe('2026-07-04T23:00:00.000Z')
  })
  it('dia da troca de horário em Lisboa: janela do dia tem 23 h', () => {
    const start = localMidnightMs('2026-03-29', 'Europe/Lisbon')
    const end = localMidnightMs('2026-03-30', 'Europe/Lisbon')
    expect((end - start) / 3_600_000).toBe(23)
  })
  it('fuso inválido cai em SP', () => {
    expect(localMidnightMs('2026-12-05', 'Nope/Zone')).toBe(localMidnightMs('2026-12-05', 'America/Sao_Paulo'))
  })
})

describe('addDaysToKey', () => {
  it('atravessa mês e ano', () => {
    expect(addDaysToKey('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDaysToKey('2026-01-01', -28)).toBe('2025-12-04')
  })
})

describe('localReportWindows', () => {
  // 06/12 09:00 em SP = 12:00Z
  const now = Date.parse('2026-12-06T12:00:00Z')

  it('SP: ontem = 05/12 local completo', () => {
    const w = localReportWindows(now, 'America/Sao_Paulo')
    expect(w.today).toBe('2026-12-06')
    expect(new Date(w.yesterday.startMs).toISOString()).toBe('2026-12-05T03:00:00.000Z')
    expect(new Date(w.yesterday.endMs).toISOString()).toBe('2026-12-06T03:00:00.000Z')
    expect(w.yesterday.firstDay).toBe('2026-12-05')
    expect(w.yesterday.lastDay).toBe('2026-12-05')
  })

  it('7 e 28 dias terminam ontem (hoje fica fora)', () => {
    const w = localReportWindows(now, 'America/Sao_Paulo')
    expect(w.last7Days.firstDay).toBe('2026-11-29')
    expect(w.last7Days.lastDay).toBe('2026-12-05')
    expect(w.last28Days.firstDay).toBe('2026-11-08')
    expect(w.last28Days.endMs).toBe(w.yesterday.endMs)
  })

  it('Manaus às 23:30 local de 05/12 (03:30Z de 06/12): hoje ainda é 05/12', () => {
    const w = localReportWindows(Date.parse('2026-12-06T03:30:00Z'), 'America/Manaus')
    expect(w.today).toBe('2026-12-05')
    expect(w.yesterday.firstDay).toBe('2026-12-04')
  })

  it('mês anterior: dia 1 de janeiro ⇒ dezembro do ano anterior', () => {
    const w = localReportWindows(Date.parse('2027-01-01T12:00:00Z'), 'America/Sao_Paulo')
    expect(w.previousMonth.monthKey).toBe('2026-12')
    expect(w.previousMonth.firstDay).toBe('2026-12-01')
    expect(w.previousMonth.lastDay).toBe('2026-12-31')
    expect(new Date(w.previousMonth.endMs).toISOString()).toBe('2027-01-01T03:00:00.000Z')
  })

  it('Lisboa: mês anterior atravessa a troca de horário de outubro', () => {
    const w = localReportWindows(Date.parse('2026-11-01T10:00:00Z'), 'Europe/Lisbon')
    expect(new Date(w.previousMonth.startMs).toISOString()).toBe('2026-09-30T23:00:00.000Z')
    expect(new Date(w.previousMonth.endMs).toISOString()).toBe('2026-11-01T00:00:00.000Z')
  })
})

describe('localTimeOfDay', () => {
  it('SP e Lisboa', async () => {
    const { localTimeOfDay } = await import('../localReportWindows')
    expect(localTimeOfDay(Date.parse('2026-12-05T23:00:00Z'), 'America/Sao_Paulo')).toBe('20:00')
    expect(localTimeOfDay(Date.parse('2026-12-06T03:05:00Z'), 'America/Sao_Paulo')).toBe('00:05')
    expect(localTimeOfDay(Date.parse('2026-07-05T23:00:00Z'), 'Europe/Lisbon')).toBe('00:00')
  })
})
