import { describe, it, expect, afterEach, vi } from 'vitest'
import { generateTodayPastInstances } from '../doseInstanceGenerator'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

const SP = 'America/Sao_Paulo'
const base = { id: 'p1', user_id: 'u1', medicine_id: 'm1', frequency: 'diário', time_schedule: ['08:00', '14:00', '22:00'], dosage_per_intake: 1, start_date: '2026-12-01', end_date: null, active: true }
// 15:00 em São Paulo (UTC-3) = 18:00Z
const NOW = '2026-12-16T18:00:00.000Z'

describe('generateTodayPastInstances (PO-135-15)', () => {
  it('diário 3×: só os horários de hoje que já passaram', () => {
    const out = generateTodayPastInstances(base, NOW, SP)
    expect(out.map((i) => i.scheduled_for)).toEqual(['2026-12-16T11:00:00.000Z', '2026-12-16T17:00:00.000Z'])
  })

  it('semanal e mensal com início no passado: só a ocorrência de hoje, nunca a de semanas/meses antes', () => {
    const weekly = { ...base, frequency: 'semanal', weekdays: ['quarta'], time_schedule: ['08:00'], start_date: '2026-10-01' }
    const monthly = { ...base, frequency: 'intervalo_dias', interval_days: 30, time_schedule: ['08:00'], start_date: '2026-11-16' }
    expect(generateTodayPastInstances(weekly, NOW, SP).map((i) => i.scheduled_for)).toEqual(['2026-12-16T11:00:00.000Z'])
    expect(generateTodayPastInstances(monthly, NOW, SP).map((i) => i.scheduled_for)).toEqual(['2026-12-16T11:00:00.000Z'])
  })

  it('virada do dia no fuso do dono: 23:59 e 00:01 locais', () => {
    const late = generateTodayPastInstances(base, '2026-12-17T02:59:00.000Z', SP) // 23:59 do dia 16 em SP
    expect(late).toHaveLength(3)
    expect(generateTodayPastInstances(base, '2026-12-17T03:01:00.000Z', SP)).toEqual([]) // 00:01 do dia 17
  })

  it('nada: horário futuro, início futuro, inativo, sob demanda, sem horário, now inválido', () => {
    expect(generateTodayPastInstances({ ...base, time_schedule: ['20:00'] }, NOW, SP)).toEqual([])
    expect(generateTodayPastInstances({ ...base, start_date: '2026-12-17' }, NOW, SP)).toEqual([])
    expect(generateTodayPastInstances({ ...base, active: false }, NOW, SP)).toEqual([])
    expect(generateTodayPastInstances({ ...base, frequency: 'quando_necessário' }, NOW, SP)).toEqual([])
    expect(generateTodayPastInstances({ ...base, time_schedule: [] }, NOW, SP)).toEqual([])
    expect(generateTodayPastInstances(base, 'x', SP)).toEqual([])
    expect(generateTodayPastInstances(null, NOW, SP)).toEqual([])
  })

  it('sinceYesterday: semanal aplicado ontem (terça, início ontem) ⇒ a ocorrência de ontem', () => {
    const weekly = { ...base, frequency: 'semanal', weekdays: ['terça'], time_schedule: ['08:00'], start_date: '2026-12-15' }
    expect(generateTodayPastInstances(weekly, NOW, SP, null, { sinceYesterday: true }).map((i) => i.scheduled_for)).toEqual(['2026-12-15T11:00:00.000Z'])
    expect(generateTodayPastInstances(weekly, NOW, SP)).toEqual([])
  })

  it('sinceYesterday: nunca antes do início nem antes de ontem', () => {
    const daily = { ...base, time_schedule: ['08:00'] }
    expect(generateTodayPastInstances({ ...daily, start_date: '2026-12-16' }, NOW, SP, null, { sinceYesterday: true }).map((i) => i.scheduled_for))
      .toEqual(['2026-12-16T11:00:00.000Z'])
    expect(generateTodayPastInstances(daily, NOW, SP, null, { sinceYesterday: true }).map((i) => i.scheduled_for))
      .toEqual(['2026-12-15T11:00:00.000Z', '2026-12-16T11:00:00.000Z'])
  })
})

