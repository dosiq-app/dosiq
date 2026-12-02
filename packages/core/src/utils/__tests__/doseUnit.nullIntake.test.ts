import { describe, it, expect } from 'vitest'
import { formatIntakeDose, formatDoseItem, applicationCountText } from '../doseUnit'

// Spec 135 B1 (PO-135-1): tratamento legado sem unidade de dose. Injetável conta aplicações em toda tela;
// sólido e líquido oral seguem como estavam.
describe('formatIntakeDose — unidade de dose nula (PO-135-1)', () => {
  it('injetável líquido (mg/mL) sem unidade ⇒ aplicações, nunca "1 mL"', () => {
    expect(formatIntakeDose(1, null, { dosage_unit: 'mg/ml', dosage_per_pill: 1.34, presentation: 'injetavel' })).toBe('1 aplicação')
    expect(formatIntakeDose('2', undefined, { dosage_unit: 'mg/ml', presentation: 'injetavel' })).toBe('2 aplicações')
  })
  it('injetável de massa (mg) sem unidade ⇒ aplicações, com a massa entre parênteses', () => {
    expect(formatIntakeDose(1, null, { dosage_unit: 'mg', dosage_per_pill: 2.5, presentation: 'injetavel' })).toBe('1 aplicação (2,5 mg)')
    expect(formatIntakeDose(1, null, { dosage_unit: 'mg', presentation: 'injetavel' })).toBe('1 aplicação')
  })
  it('injetável COM unidade não muda', () => {
    expect(formatIntakeDose(2.5, 'mg', { dosage_unit: 'mg/ml', dosage_per_pill: 5, presentation: 'injetavel' })).toBe(
      formatIntakeDose(2.5, 'mg', { dosage_unit: 'mg/ml', dosage_per_pill: 5 }),
    )
  })
  it('líquido oral sem unidade segue "mL"; sólido segue igual', () => {
    expect(formatIntakeDose(5, null, { dosage_unit: 'mg/ml', presentation: 'liquido' })).toBe(formatIntakeDose(5, null, { dosage_unit: 'mg/ml' }))
    expect(formatIntakeDose(2, null, { dosage_unit: 'mg', dosage_per_pill: 50, presentation: 'comprimido' })).toBe(
      formatIntakeDose(2, null, { dosage_unit: 'mg', dosage_per_pill: 50 }),
    )
  })
  it('consumidores sem forma (push/bot/LA via formatDoseItem, QR, chatbot) ficam como antes', () => {
    expect(formatDoseItem({ dosagePerIntake: 1, intakeUnit: null, dosageUnit: 'mg/ml', dosagePerPill: 1.34 })).toBe('1 mL')
  })
  it('applicationCountText: inválido ⇒ vazio', () => {
    expect(applicationCountText(1)).toBe('1 aplicação')
    expect(applicationCountText('0,5')).toBe('0,5 aplicação')
    expect(applicationCountText(3)).toBe('3 aplicações')
    expect(applicationCountText(null)).toBe('')
    expect(applicationCountText('')).toBe('')
  })
})
