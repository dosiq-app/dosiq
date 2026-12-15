import { doseTimeA11yLabel, doseTimezoneCaption } from '../doseTimeLabel'

describe('doseTimeA11yLabel', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('fusos iguais: só o horário falado', () => {
    expect(doseTimeA11yLabel('08:00', null)).toBe('8 horas')
    expect(doseTimeA11yLabel('08:30', null)).toBe('8 horas e 30 minutos')
  })

  it('fusos divergentes: o fuso vai junto do horário (DR5)', () => {
    expect(doseTimeA11yLabel('08:00', 'São Paulo')).toBe('8 horas, horário de São Paulo')
    expect(doseTimeA11yLabel('01:05', 'Lisboa')).toBe('1 hora e 5 minutos, horário de Lisboa')
    expect(doseTimeA11yLabel('00:00', 'Kiritimati')).toBe('0 horas, horário de Kiritimati')
  })

  it('horário ausente ou fora do formato: devolve o texto como veio', () => {
    expect(doseTimeA11yLabel('--:--', 'São Paulo')).toBe('--:--')
    expect(doseTimeA11yLabel('', null)).toBe('')
    expect(doseTimeA11yLabel(undefined, 'Lisboa')).toBe('')
  })
})

describe('doseTimezoneCaption', () => {
  it('cartão único: legenda curta; lista: cabeçalho no plural', () => {
    expect(doseTimezoneCaption('São Paulo', 'single')).toBe('horário de São Paulo')
    expect(doseTimezoneCaption('São Paulo', 'list')).toBe('Horários de São Paulo')
  })

  it('sem divergência: nenhuma legenda', () => {
    expect(doseTimezoneCaption(null, 'single')).toBeNull()
    expect(doseTimezoneCaption(null, 'list')).toBeNull()
  })
})
