import { describe, it, expect } from 'vitest'
import { needsDoseUnitQuestion, moleculeOf, frequencyContradiction } from '../treatmentQuestions'

const inj = { presentation: 'injetavel', dosage_unit: 'mg/ml' }

describe('needsDoseUnitQuestion (PO-135-10)', () => {
  it('injetável, unidade nula, dose ≠ 1 ⇒ pergunta', () => {
    expect(needsDoseUnitQuestion(inj, { dosage_per_intake: 2.5, intake_unit: null })).toBe(true)
    expect(needsDoseUnitQuestion(inj, { dosage_per_intake: '0,5', intake_unit: null })).toBe(true)
  })
  it('sem pergunta: dose 1 / "1,0", vazia, 0, NULL, unidade preenchida, não injetável', () => {
    expect(needsDoseUnitQuestion(inj, { dosage_per_intake: 1 })).toBe(false)
    expect(needsDoseUnitQuestion(inj, { dosage_per_intake: '1,0' })).toBe(false)
    expect(needsDoseUnitQuestion(inj, { dosage_per_intake: '' })).toBe(false)
    expect(needsDoseUnitQuestion(inj, { dosage_per_intake: 0 })).toBe(false)
    expect(needsDoseUnitQuestion(inj, { dosage_per_intake: null })).toBe(false)
    expect(needsDoseUnitQuestion(inj, { dosage_per_intake: 2.5, intake_unit: 'mg' })).toBe(false)
    expect(needsDoseUnitQuestion({ presentation: 'comprimido' }, { dosage_per_intake: 2 })).toBe(false)
    expect(needsDoseUnitQuestion(null, { dosage_per_intake: 2 })).toBe(false)
  })
  it('só com concentração em mg ou UI (as opções do card): mcg, g, un ou sem unidade ⇒ sem pergunta', () => {
    expect(needsDoseUnitQuestion({ presentation: 'injetavel', dosage_unit: 'ui/ml' }, { dosage_per_intake: 10 })).toBe(true)
    for (const dosage_unit of ['mcg', 'g', 'un', null]) {
      expect(needsDoseUnitQuestion({ presentation: 'injetavel', dosage_unit }, { dosage_per_intake: 2.5 })).toBe(false)
    }
  })
})

describe('moleculeOf (E-B7)', () => {
  it('normaliza acento, caixa, inglês e sufixos', () => {
    expect(moleculeOf({ active_ingredient: 'Semaglutida 1mg' })).toBe('semaglutida')
    expect(moleculeOf({ active_ingredient: 'SEMAGLUTÍDA' })).toBe('semaglutida')
    expect(moleculeOf({ active_ingredient: 'tirzepatide' })).toBe('tirzepatida')
    expect(moleculeOf({ active_ingredient: 'liraglutida' })).toBe('liraglutida')
  })
  it('fora ⇒ null; nunca pelo nome', () => {
    expect(moleculeOf({ active_ingredient: '' })).toBeNull()
    expect(moleculeOf({ active_ingredient: null })).toBeNull()
    expect(moleculeOf({ active_ingredient: 'metformina' })).toBeNull()
    expect(moleculeOf({ name: 'Ozempic' } as never)).toBeNull()
  })
})

describe('frequencyContradiction (PO-135-12)', () => {
  const sema = { presentation: 'injetavel', active_ingredient: 'semaglutida', therapeutic_class_code: 'A10S' }
  it('semaglutida injetável diária ⇒ card', () => {
    expect(frequencyContradiction(sema, { frequency: 'diário', time_schedule: ['08:00'] })).toBe('not_weekly')
    expect(frequencyContradiction({ ...sema, active_ingredient: 'tirzepatida' }, { frequency: 'dias_alternados' })).toBe('not_weekly')
  })
  it('semanal com 2+ horários ou dias ⇒ card', () => {
    expect(frequencyContradiction(sema, { frequency: 'semanal', time_schedule: ['08:00', '20:00'], weekdays: ['seg'] })).toBe('weekly_multiple_times')
    expect(frequencyContradiction(sema, { frequency: 'semanal', time_schedule: ['08:00'], weekdays: ['seg', 'qui'] })).toBe('weekly_multiple_times')
  })
  it('sem card: semanal simples, a cada 7 dias, mensal, oral, liraglutida diária, sem princípio ("Ozempic"), sob demanda, classe não GLP-1', () => {
    expect(frequencyContradiction(sema, { frequency: 'semanal', time_schedule: ['08:00'], weekdays: ['seg'] })).toBeNull()
    expect(frequencyContradiction(sema, { frequency: 'intervalo_dias', interval_days: 7 })).toBeNull()
    expect(frequencyContradiction(sema, { frequency: 'intervalo_dias', interval_days: 30 })).toBeNull()
    expect(frequencyContradiction({ ...sema, presentation: 'comprimido' }, { frequency: 'diário' })).toBeNull()
    expect(frequencyContradiction({ ...sema, active_ingredient: 'liraglutida' }, { frequency: 'diário' })).toBeNull()
    expect(frequencyContradiction({ presentation: 'injetavel', active_ingredient: null, therapeutic_class_code: 'A10S' }, { frequency: 'diário' })).toBeNull()
    expect(frequencyContradiction(sema, { frequency: 'quando_necessário' })).toBeNull()
    expect(frequencyContradiction({ ...sema, therapeutic_class_code: 'C09A' }, { frequency: 'diário' })).toBeNull()
  })
})

import { pickSetupCard } from '../treatmentSetup'

describe('pickSetupCard com perguntas da fatia B', () => {
  const base = { protocols: [{ id: 'p1', medicine_id: 'm1' }, { id: 'p2', medicine_id: 'm2' }], loggedProtocolIds: [], verdicts: {}, orphanMedicines: [], today: '2026-12-16' }
  it('unidade vem antes de frequência e de vincular; frequência antes de vincular', () => {
    expect(pickSetupCard({ ...base, unitQuestionIds: ['p2'], frequencyContradictions: { p1: 'not_weekly' }, linkCandidateIds: ['m1'] })).toEqual({ kind: 'unidade', protocolId: 'p2' })
    expect(pickSetupCard({ ...base, frequencyContradictions: { p1: 'not_weekly' }, linkCandidateIds: ['m2'] })).toEqual({ kind: 'frequencia', protocolId: 'p1', contradiction: 'not_weekly' })
  })
  it('confira e forma seguem na frente', () => {
    const verdicts = { p1: { status: 'incoerente', reason: 'volume', box: null, doseMass: null, probableSide: 'dose', fixAvailable: false, multidose: false } } as never
    expect(pickSetupCard({ ...base, verdicts, unitQuestionIds: ['p2'] })?.kind).toBe('confira')
  })
  it('sem perguntas ⇒ fila de antes', () => {
    expect(pickSetupCard({ ...base, frequencyContradictions: { p1: null } })).toBeNull()
  })
})
