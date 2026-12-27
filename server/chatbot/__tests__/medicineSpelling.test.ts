import { describe, it, expect } from 'vitest'
import { fixMedicineNames } from '../medicineSpelling.js'

const NAMES = ['Lantus', 'Glatus', 'Mounjaro', 'Losartana Potássica', 'Vitamina C', 'AAS']
const fix = (answer: string, known: string[] = [], names = NAMES) => fixMedicineNames(answer, names, known)

describe('fixMedicineNames', () => {
  it.each([
    ['Sua próxima dose é **Lantun**, amanhã.', 'Sua próxima dose é **Lantus**, amanhã.'],
    ['Lantur e Glatu', 'Lantus e Glatus'],
    ['- Losartina 08:00\n- Losartanta 20:00', '- Losartana 08:00\n- Losartana 20:00'],
    ['Mounjao, 5 mg', 'Mounjaro, 5 mg'],
  ])('corrige %j', (answer, expected) => {
    expect(fix(answer)).toBe(expected)
  })

  it.each([
    'Lantus e Glatus sem registro',
    'Vitaminas ajudam em geral.',
    'vitamino e lantun em minúscula',
    'LOSARTANA às 08:00',
    'Potassica sem acento',
    'Antes de dormir',
    'Lantan, com duas letras erradas',
    'Valsartana é outro remédio',
    'AAX não é nome longo',
  ])('não mexe em %j', (answer) => {
    expect(fix(answer)).toBe(answer)
  })

  it('não troca o remédio que a pessoa citou nem o que está nos dados', () => {
    expect(fix('Lipless não aparece nos registros.', ['tomo lipless também?'], ['Lipoless'])).toBe('Lipless não aparece nos registros.')
    expect(fix('Lipless não aparece nos registros.', [], ['Lipoless', 'Lipless'])).toBe('Lipless não aparece nos registros.')
  })

  it('na dúvida entre dois nomes, deixa como está', () => {
    expect(fix('Lantos às 09:00', [], ['Lantus', 'Lantis'])).toBe('Lantos às 09:00')
  })

  it('sem remédio cadastrado, devolve igual', () => {
    expect(fix('Lantun', [], [])).toBe('Lantun')
  })
})
