import { describe, it, expect, afterEach, jest } from '@jest/globals'
import { formatIntakeDose } from '@dosiq/core'
import { linkReasonText, treatmentDoseText, treatmentDoseLine, treatmentSetupRows } from '@dashboard/utils/setupCopy'

afterEach(() => {
  jest.clearAllMocks()
  jest.clearAllTimers()
})

// Spec 135 B1 (PO-135-1): o mesmo tratamento legado lê igual no cabeçalho, no miolo e na aba.
describe('leitura única do injetável sem unidade', () => {
  const medicine = { name: 'Ozempic', presentation: 'injetavel', dosage_per_pill: 1.34, dosage_unit: 'mg/ml' }
  const protocol = { dosage_per_intake: 1, intake_unit: null, frequency: 'semanal', weekdays: ['terça'], time_schedule: ['08:00'], medicine }
  it('cabeçalho, aba e miolo dizem "1 aplicação"', () => {
    expect(treatmentDoseText(protocol, medicine)).toBe('1 aplicação')
    expect(treatmentDoseLine(protocol, medicine)).toBe('1 aplicação')
    expect(formatIntakeDose(1, null, medicine)).toBe('1 aplicação')
    const rows = JSON.stringify(treatmentSetupRows(protocol, medicine, '2026-12-02', '10:00'))
    expect(rows).toContain('1 aplicação')
    expect(rows).not.toContain('1 mL')
  })
  it('com unidade: "2,5 mg por aplicação"', () => {
    const p = { ...protocol, dosage_per_intake: 2.5, intake_unit: 'mg' }
    expect(treatmentDoseLine(p, medicine)).toBe('2,5 mg por aplicação')
  })
  it('miolo mostra a força no formato do rótulo (A7)', () => {
    const m = { ...medicine, dosage_per_pill: 30, concentration_volume_ml: 0.5 }
    expect(JSON.stringify(treatmentSetupRows({ ...protocol, medicine: m }, m, '2026-12-02', '10:00'))).toContain('15 mg / 0,5 mL')
  })
})

describe('linkReasonText (A5)', () => {
  it('forma fora da lista ⇒ forma', () => {
    expect(linkReasonText({ presentation: 'comprimido', dosage_per_pill: 5 }, { forms: ['injetavel'] })).toBe('Confira e vincule para corrigir a forma.')
  })
  it('sem dosagem ⇒ dosagem', () => {
    expect(linkReasonText({ presentation: 'injetavel', dosage_per_pill: null }, { forms: ['injetavel'] })).toBe('Confira e vincule para completar a dosagem.')
  })
  it('forma e dosagem ok ⇒ identidade', () => {
    expect(linkReasonText({ presentation: 'injetavel', dosage_per_pill: 5 }, { forms: ['injetavel'] })).toBe('Confira e vincule para ligar ao registro oficial.')
  })
})
