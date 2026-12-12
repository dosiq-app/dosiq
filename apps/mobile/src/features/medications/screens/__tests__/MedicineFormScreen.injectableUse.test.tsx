// MedicineFormScreen — pergunta de uso do injetável manual (spec 141, PO-141-9/10).

import React from 'react'
import { render, fireEvent, act, waitFor } from '@testing-library/react-native'
import MedicineFormScreen from '../MedicineFormScreen'

const mockUpdate = jest.fn()
const mockCreate = jest.fn()
const mockNav = { goBack: jest.fn(), push: jest.fn(), popTo: jest.fn(), navigate: jest.fn(), setParams: jest.fn() }
const mockRoute: { params: any } = { params: {} }
const mockCrossTab = jest.fn()
jest.mock('@navigation/navigateCrossTab', () => ({ navigateCrossTab: (...args: any[]) => mockCrossTab(...args) }))
const mockProtocols: { rows: any[] } = { rows: [] }
const mockFocus: { cb: (() => void) | null } = { cb: null }

jest.mock('@react-navigation/native', () => ({
  // Como o real: com a tela focada, callback novo roda de novo (RC6 #968 — era assim que o último item
  // da fila fechava o form recém-aberto).
  useFocusEffect: (cb: () => void) => {
    mockFocus.cb = cb
    require('react').useEffect(() => {
      cb()
    }, [cb])
  },
  useIsFocused: () => true,
  useNavigation: () => mockNav,
  useRoute: () => mockRoute,
}))
jest.mock('@medications/hooks/useMedicineMutation', () => ({
  useMedicineMutation: () => ({ create: mockCreate, update: mockUpdate, isLoading: false }),
}))
jest.mock('@medications/hooks/useMedicines', () => ({ useMedicines: () => ({ data: [], loading: false }) }))
jest.mock('@shared/hooks/useMedicineDatabase', () => ({ useMedicineDatabase: () => ({ items: null, isLoading: false }) }))
jest.mock('@medications/components/MedicineAnvisaSheet', () => ({ MedicineAnvisaSheet: () => null }))
jest.mock('@medications/components/AnvisaBanner', () => ({ AnvisaBanner: () => null }))
jest.mock('@treatments/services/protocolService', () => ({
  protocolService: { getByMedicineId: jest.fn(async () => mockProtocols.rows) },
}))
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { SafeAreaView: View, SafeAreaProvider: ({ children }) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }
})

afterEach(() => {
  jest.clearAllMocks()
  jest.clearAllTimers()
  mockRoute.params = {}
  mockProtocols.rows = []
  mockFocus.cb = null
})


// Spec 141 (FR-006 · Q3 · RC3 R5): pergunta de uso no form completo de injetável SEM caixa.
const TG = {
  id: 'm2', name: 'TG', presentation: 'injetavel', dosage_per_pill: 30, dosage_unit: 'mg/ml',
  type: 'medicamento', concentration_volume_ml: 0.5, shelf_life_days: null, anvisa_registration: null,
}

function edit(medicine: Record<string, unknown>) {
  mockRoute.params = { medicine }
  mockUpdate.mockImplementation(async (_id, payload) => ({ ...medicine, ...payload }))
  return render(<MedicineFormScreen />)
}

const checked = (utils, id: string) => utils.getByTestId(id).props.accessibilityState.checked

describe('PO-141-9 — pergunta de uso no form completo', () => {
  it('edição de não injetável trocada para injetável: pergunta sem marcação (a unidade antiga não responde)', () => {
    const utils = edit({ ...TG, id: 'm3', presentation: 'comprimido', dosage_per_pill: 25, dosage_unit: 'mg', concentration_volume_ml: null })
    fireEvent.press(utils.getByTestId('presentation-chip-injetavel'))
    expect(checked(utils, 'injectable-use-inteiro')).toBe(false)
    expect(checked(utils, 'injectable-use-divide')).toBe(false)
  })

  it('novo manual injetável: pergunta sem marcação, sem campos de dosagem; salvar pede a resposta', async () => {
    const utils = render(<MedicineFormScreen />)
    fireEvent.changeText(utils.getByLabelText('Nome'), 'TG')
    fireEvent.press(utils.getByTestId('presentation-chip-injetavel'))
    expect(checked(utils, 'injectable-use-inteiro')).toBe(false)
    expect(checked(utils, 'injectable-use-divide')).toBe(false)
    expect(utils.queryByTestId('unit-chip-mg')).toBeNull()
    await act(async () => fireEvent.press(utils.getByText('Salvar remédio')))
    expect(mockCreate).not.toHaveBeenCalled()
    expect(utils.getByText('Escolha como você usa cada frasco, caneta ou seringa')).toBeTruthy()
  })

  it('novo manual, uso inteiro: mg/mcg/UI, grava mg e manda o uso ao evento', async () => {
    mockCreate.mockResolvedValue({ id: 'new' })
    const utils = render(<MedicineFormScreen />)
    fireEvent.changeText(utils.getByLabelText('Nome'), 'TG')
    fireEvent.press(utils.getByTestId('presentation-chip-injetavel'))
    fireEvent.press(utils.getByTestId('injectable-use-inteiro'))
    for (const u of ['mg/ml', 'ui/ml']) expect(utils.queryByTestId(`unit-chip-${u}`)).toBeNull()
    expect(utils.getByTestId('unit-chip-mcg')).toBeTruthy()
    fireEvent.changeText(utils.getByLabelText('Concentração'), '2,5')
    fireEvent.press(utils.getByTestId('unit-chip-mg'))
    await act(async () => fireEvent.press(utils.getByText('Salvar remédio')))
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ dosage_unit: 'mg', dosage_per_pill: 2.5 }),
      expect.objectContaining({ source: 'manual', injectableUse: 'inteiro' }),
    )
  })

  it('edição sem registro vem marcada pela unidade gravada (Q3): mg/ml ⇒ divide; mg ⇒ inteiro', () => {
    const a = edit(TG)
    expect(checked(a, 'injectable-use-divide')).toBe(true)
    a.unmount()
    const b = edit({ ...TG, dosage_per_pill: 2.5, dosage_unit: 'mg', concentration_volume_ml: null })
    expect(checked(b, 'injectable-use-inteiro')).toBe(true)
  })

  it('edição com registro ANVISA: sem pergunta, unidades de hoje', () => {
    const utils = edit({ ...TG, anvisa_registration: '112600202' })
    expect(utils.queryByTestId('injectable-use')).toBeNull()
    expect(utils.getByTestId('unit-chip-mg/ml')).toBeTruthy()
    expect(utils.getByTestId('unit-chip-mg')).toBeTruthy()
  })

  it('edição de não injetável: sem pergunta', () => {
    const utils = edit({ ...TG, presentation: 'comprimido', dosage_per_pill: 25, dosage_unit: 'mg', concentration_volume_ml: null })
    expect(utils.queryByTestId('injectable-use')).toBeNull()
  })
})

describe('PO-141-10 — trocar a resposta limpa unidade e volume', () => {
  it('mg/ml trocado para inteiro: só mg/mcg/UI, nada marcado, volume não é herdado no salvar', async () => {
    const utils = edit(TG)
    fireEvent.press(utils.getByTestId('injectable-use-inteiro'))
    expect(utils.queryByTestId('unit-chip-mg/ml')).toBeNull()
    for (const u of ['mg', 'mcg', 'ui']) expect(checked(utils, `unit-chip-${u}`)).toBe(false)
    fireEvent.press(utils.getByTestId('unit-chip-mg'))
    await act(async () => fireEvent.press(utils.getByText('Salvar remédio')))
    const [, payload, opts] = mockUpdate.mock.calls[0]
    expect(payload.dosage_unit).toBe('mg')
    expect(payload.concentration_volume_ml ?? null).toBeNull()
    expect(opts).toEqual({ injectableUse: 'inteiro' })
  })
})
