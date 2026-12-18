import React from 'react'
import { render, act } from '@testing-library/react-native'

const mockOrder: string[] = []
const mockFinish = jest.fn(() => { mockOrder.push('finish') })
const mockAsk = jest.fn(() => { mockOrder.push('ask'); return Promise.resolve() })
let mockParams: any = {}
let mockOnDone: (() => Promise<unknown>) | null = null

jest.mock('@react-navigation/native', () => ({ useRoute: () => ({ params: mockParams }) }))
jest.mock('../OnboardingContext', () => ({ useOnboarding: () => ({ finish: mockFinish, medicine: { id: 'm1' } }) }))
jest.mock('@treatments/takenToday/takenTodayContext', () => ({ useTakenToday: () => ({ askTakenToday: mockAsk }) }))
jest.mock('@stock/screens/StockInitialBalanceScreen', () => ({
  __esModule: true,
  default: ({ onDone }: any) => { mockOnDone = onDone; return null },
}))

import OnboardingStockInitialBalanceStep from '../screens/OnboardingStockInitialBalanceStep'

describe('OnboardingStockInitialBalanceStep', () => {
  afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers(); mockOrder.length = 0; mockOnDone = null })

  it('com tratamento salvo: pergunta "já tomou hoje?" antes de concluir', async () => {
    const protocol = { id: 'p-saved' }
    mockParams = { takenTodayProtocol: protocol }
    render(<OnboardingStockInitialBalanceStep />)
    await act(async () => { await mockOnDone?.() })
    expect(mockAsk).toHaveBeenCalledWith({ protocol, medicine: { id: 'm1' }, entryPoint: 'onboarding', newTreatment: true })
    expect(mockOrder).toEqual(['ask', 'finish'])
  })

  it('sem tratamento salvo: conclui sem perguntar', async () => {
    mockParams = {}
    render(<OnboardingStockInitialBalanceStep />)
    await act(async () => { await mockOnDone?.() })
    expect(mockAsk).not.toHaveBeenCalled()
    expect(mockFinish).toHaveBeenCalledTimes(1)
  })
})
