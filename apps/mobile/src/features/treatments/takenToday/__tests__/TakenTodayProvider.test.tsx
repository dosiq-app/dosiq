import React, { useEffect } from 'react'
import { render, act } from '@testing-library/react-native'

const mockShow = jest.fn()
const mockRegister = jest.fn()
const mockAlready = jest.fn()
const mockStockMode = jest.fn()
const mockGenerate = jest.fn()
let mockSheet: any = null

jest.mock('@dosiq/core', () => ({
  ...jest.requireActual('@dosiq/core'),
  generateTodayPastInstances: (...a: unknown[]) => mockGenerate(...a),
}))
jest.mock('@react-native-async-storage/async-storage', () => ({ multiRemove: jest.fn(() => Promise.resolve()) }))
jest.mock('@shared/timezone', () => ({ getScheduleTimezoneNow: () => 'America/Sao_Paulo' }))
jest.mock('@shared/components/feedback/Toast', () => ({ useToast: () => ({ show: mockShow }) }))
jest.mock('@platform/analytics/productAnalytics', () => ({ logEvent: jest.fn() }))
jest.mock('@platform/alarms/doseChangedBus', () => ({ emitDoseChanged: jest.fn() }))
jest.mock('@shared/hooks/useStockTracking', () => ({ useStockTracking: () => ({ enabled: false }) }))
jest.mock('@shared/hooks/usePenDevice', () => ({ usePenDeviceSubscription: () => undefined }))
jest.mock('@treatments/services/takenTodayService', () => ({ registerTakenToday: (...a: unknown[]) => mockRegister(...a) }))
jest.mock('../alreadyTakenToday', () => ({ alreadyTakenToday: (...a: unknown[]) => mockAlready(...a) }))
jest.mock('../stockModeFor', () => ({ stockModeFor: (...a: unknown[]) => mockStockMode(...a) }))
jest.mock('../treatmentSummary', () => ({ treatmentSummary: () => 'resumo' }))
jest.mock('@treatments/components/TakenTodaySheet', () => ({
  __esModule: true,
  default: (props: any) => { mockSheet = props; return null },
}))

import { TakenTodayProvider } from '../TakenTodayProvider'
import { useTakenToday } from '../takenTodayContext'

const inst = (id: string, hh: string) => ({ protocol_id: id, medicine_id: 'm1', scheduled_for: `2026-12-18T${hh}:00:00.000Z`, expected_dose: 1, status: 'pending' })

function Asker({ onReady }: { onReady: (ask: any) => void }) {
  const { askTakenToday } = useTakenToday()
  useEffect(() => { onReady(askTakenToday) }, [askTakenToday, onReady])
  return null
}

function mount() {
  let ask: any = null
  render(<TakenTodayProvider><Asker onReady={(a) => { ask = a }} /></TakenTodayProvider>)
  return () => ask
}

describe('TakenTodayProvider', () => {
  afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers(); mockSheet = null })

  it('pergunta começada depois vence a que ainda lia o banco', async () => {
    const ask = mount()
    let releaseFirst: (v: boolean) => void = () => {}
    mockGenerate.mockImplementation((p: any) => [inst(p.id, p.id === 'old' ? '11' : '12')])
    mockAlready.mockImplementationOnce(() => new Promise<boolean>((r) => { releaseFirst = r })).mockResolvedValue(false)
    mockStockMode.mockResolvedValue('consume')

    let first: Promise<void> = Promise.resolve()
    await act(async () => { first = ask()({ protocol: { id: 'old' }, medicine: null, entryPoint: 'treatment_form', newTreatment: false }) })
    await act(async () => { void ask()({ protocol: { id: 'new' }, medicine: null, entryPoint: 'treatment_form', newTreatment: false }) })
    expect(mockSheet.slots.map((s: any) => s.key)).toEqual(['2026-12-18T12:00:00.000Z'])
    await act(async () => { releaseFirst(false); await first })
    expect(mockSheet.slots.map((s: any) => s.key)).toEqual(['2026-12-18T12:00:00.000Z'])
  })

  it('confirmar sem horário desta pergunta não registra nem avisa sucesso', async () => {
    const ask = mount()
    mockGenerate.mockReturnValue([inst('p1', '11'), inst('p1', '12')])
    mockAlready.mockResolvedValue(false)
    mockStockMode.mockResolvedValue('consume')
    await act(async () => { void ask()({ protocol: { id: 'p1' }, medicine: null, entryPoint: 'treatment_form', newTreatment: false }) })
    await act(async () => { mockSheet.onConfirm(['2026-12-18T09:00:00.000Z']) })
    expect(mockRegister).not.toHaveBeenCalled()
    expect(mockShow).not.toHaveBeenCalled()
    expect(mockSheet.visible).toBe(true)
  })
})
