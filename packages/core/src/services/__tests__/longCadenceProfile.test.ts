import { describe, expect, it } from 'vitest'
import { isLongCadenceProfile, classifyWedge } from '../trackedMeasure'

// Spec 135 F2 (PO-135-16): modo cadência longa = cada tratamento wedge ou ≥ 7 dias.
const WEDGE = 'A10S'
const codes = { glp: WEDGE, other: 'C10A2' }
const p = (id: string, medicine_id: string, frequency: string, interval_days: number | null = null) => ({ id, medicine_id, frequency, interval_days })

describe('isLongCadenceProfile', () => {
  it('fixture: A10S é wedge', () => {
    expect(classifyWedge(WEDGE)).toBe('glp1_antiobesidade')
  })
  it.each([
    ['só mensal', [p('1', 'other', 'intervalo_dias', 30)], true],
    ['só semanal', [p('1', 'other', 'semanal')], true],
    ['wedge diário + mensal', [p('1', 'glp', 'diário'), p('2', 'other', 'intervalo_dias', 28)], true],
    ['semanal + diário não wedge', [p('1', 'other', 'semanal'), p('2', 'other', 'diário')], false],
    ['a cada 3 dias', [p('1', 'other', 'intervalo_dias', 3)], false],
    ['quando necessário', [p('1', 'other', 'quando_necessário')], false],
    ['personalizado', [p('1', 'other', 'personalizado')], false],
    ['lista vazia', [], false],
  ])('%s ⇒ %s', (_l, protocols, expected) => {
    expect(isLongCadenceProfile(protocols, codes)).toBe(expected)
  })
  it.each([
    ['semanal 1 dia', ['segunda'], true],
    ['semanal 3 dias (seg/qua/sex)', ['segunda', 'quarta', 'sexta'], false],
    ['semanal sem weekdays', null, true],
  ])('%s ⇒ %s', (_l, weekdays, expected) => {
    expect(isLongCadenceProfile([{ ...p('1', 'other', 'semanal'), weekdays }], codes)).toBe(expected)
  })
  it('wedge semanal com vários dias continua longo (decidido por classe)', () => {
    expect(isLongCadenceProfile([{ ...p('1', 'glp', 'semanal'), weekdays: ['segunda', 'quinta'] }], codes)).toBe(true)
  })
})
