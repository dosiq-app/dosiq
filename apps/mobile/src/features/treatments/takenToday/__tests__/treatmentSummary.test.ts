import { treatmentSummary } from '../treatmentSummary'

jest.mock('@shared/hooks/usePenDevice', () => ({
  formatScreenIntakeDose: (qty: unknown, unit: unknown) => `${qty}${unit ? ` ${unit}` : ' un.'}`,
}))

describe('treatmentSummary', () => {
  afterEach(() => { jest.clearAllMocks() })

  it('oral diário: nome · dose · frequência (sem concentração)', () => {
    const out = treatmentSummary({
      protocol: { dosage_per_intake: 1, intake_unit: null, frequency: 'diário' },
      medicine: { name: 'Rybelsus', presentation: 'comprimido', dosage_per_pill: 3, dosage_unit: 'mg' },
    })
    expect(out).toBe('Rybelsus · 1 un. · Todos os dias')
  })

  it('injetável semanal: o dia da semana', () => {
    const out = treatmentSummary({
      protocol: { dosage_per_intake: 2.5, intake_unit: 'mg', frequency: 'semanal', weekdays: ['quinta'] },
      medicine: { name: 'Mounjaro', presentation: 'injetavel' },
    })
    expect(out).toBe('Mounjaro · 2.5 mg · Semanal (Qui)')
  })

  it('sem remédio nem dose: só o que existir', () => {
    expect(treatmentSummary({ protocol: { frequency: 'diário' }, medicine: null })).toBe('Todos os dias')
    expect(treatmentSummary({ protocol: null, medicine: null })).toBe('')
  })
})
