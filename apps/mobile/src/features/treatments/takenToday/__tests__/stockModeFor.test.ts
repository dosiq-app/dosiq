import { stockModeFor } from '../stockModeFor'

const mockSummary = jest.fn()
jest.mock('@stock/services/stockService', () => ({ stockService: { getStockSummary: (...a: unknown[]) => mockSummary(...a) } }))

const args = (entryPoint: 'onboarding' | 'treatment_form', newTreatment: boolean) => ({
  protocol: { medicine_id: 'm1' }, medicine: null, entryPoint, newTreatment,
})

describe('stockModeFor', () => {
  afterEach(() => { jest.clearAllMocks() })

  it('onboarding nunca consome, nem consulta saldo', async () => {
    expect(await stockModeFor(args('onboarding', true), true)).toBe('pre_stock')
    expect(mockSummary).not.toHaveBeenCalled()
  })

  it('estoque desligado ⇒ caminho normal, sem consultar saldo', async () => {
    expect(await stockModeFor(args('treatment_form', false), false)).toBe('consume')
    expect(mockSummary).not.toHaveBeenCalled()
  })

  it('com saldo em uso ⇒ consome, novo ou edição', async () => {
    mockSummary.mockResolvedValue({ total_quantity: 10 })
    expect(await stockModeFor(args('treatment_form', true), true)).toBe('consume')
    expect(await stockModeFor(args('treatment_form', false), true)).toBe('consume')
  })

  it('sem saldo: tratamento novo não consome; edição não pergunta', async () => {
    mockSummary.mockResolvedValue({ total_quantity: 0 })
    expect(await stockModeFor(args('treatment_form', true), true)).toBe('pre_stock')
    expect(await stockModeFor(args('treatment_form', false), true)).toBeNull()
  })

  it('falha ao ler o saldo ⇒ não pergunta', async () => {
    mockSummary.mockRejectedValue(new Error('rede'))
    expect(await stockModeFor(args('treatment_form', true), true)).toBeNull()
  })
})
