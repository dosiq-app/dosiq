import { afterEach, describe, expect, it, vi } from 'vitest'
import { cadenceDays, reportEligibility } from '../reportEligibility'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

describe('cadenceDays', () => {
  it.each([
    [{ frequency: 'diário' }, 1],
    [{ frequency: 'semanal', weekdays: [1] }, 7],
    [{ frequency: 'semanal', weekdays: null }, 7],
    [{ frequency: 'semanal', weekdays: [] }, 7],
    [{ frequency: 'semanal', weekdays: [1, 4] }, 1],
    [{ frequency: 'intervalo_dias', interval_days: 3 }, 3],
    [{ frequency: 'intervalo_dias', interval_days: 14 }, 14],
    [{ frequency: 'intervalo_dias', interval_days: 28 }, 28],
    [{ frequency: 'intervalo_dias', interval_days: null }, 1],
    [{ frequency: 'quando_necessário' }, 1],
    [{ frequency: 'dias_alternados' }, 1],
    [{ frequency: 'personalizado' }, 1],
    [{ frequency: null }, 1],
    [{ frequency: 'fora_do_enum' }, 1],
  ])('%j ⇒ %d', (protocol, days) => {
    expect(cadenceDays(protocol)).toBe(days)
  })
})

describe('reportEligibility — tabela-verdade', () => {
  it('sem tratamento ⇒ nada', () => {
    expect(reportEligibility([])).toEqual({ daily: false, weekly: false, monthly: false })
  })
  it('diário ⇒ tudo', () => {
    expect(reportEligibility([{ frequency: 'diário' }])).toEqual({ daily: true, weekly: true, monthly: true })
  })
  it('só semanal (7 d) ⇒ só mensal', () => {
    expect(reportEligibility([{ frequency: 'semanal', weekdays: [3] }])).toEqual({ daily: false, weekly: false, monthly: true })
  })
  it('intervalo 14 ⇒ só mensal; 15 ⇒ nada', () => {
    expect(reportEligibility([{ frequency: 'intervalo_dias', interval_days: 14 }]).monthly).toBe(true)
    expect(reportEligibility([{ frequency: 'intervalo_dias', interval_days: 15 }])).toEqual({ daily: false, weekly: false, monthly: false })
  })
  it('intervalo 6 ⇒ diário/semanal; 7 ⇒ não', () => {
    expect(reportEligibility([{ frequency: 'intervalo_dias', interval_days: 6 }]).daily).toBe(true)
    expect(reportEligibility([{ frequency: 'intervalo_dias', interval_days: 7 }]).daily).toBe(false)
  })
  it('mensal (28 d) + diário ⇒ o mais curto decide', () => {
    expect(reportEligibility([{ frequency: 'intervalo_dias', interval_days: 28 }, { frequency: 'diário' }]).daily).toBe(true)
  })
  it('só tratamentos ≥ 15 d ⇒ sem mensal (M3)', () => {
    expect(reportEligibility([{ frequency: 'intervalo_dias', interval_days: 28 }, { frequency: 'intervalo_dias', interval_days: 30 }]).monthly).toBe(false)
  })
})
