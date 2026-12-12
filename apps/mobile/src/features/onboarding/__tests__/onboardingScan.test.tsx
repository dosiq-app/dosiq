// 066 Slice E (US7 · PO-12 · FR-029 · INV-1/INV-2) — "Seu primeiro remédio" do onboarding em 3 telas:
// Escolha (caixa | busca) → Busca 2C em tela cheia → "Confira" (form; em branco é o fallback). O leitor e
// a busca devolvem o rascunho ao "Confira", o composto ambíguo pergunta a dose e NADA é gravado antes do
// passo de estoque (só o contexto do wizard).

import React from 'react'
import { render, fireEvent, act } from '@testing-library/react-native'
import OnboardingMedicineStep from '../screens/OnboardingMedicineStep'
import OnboardingMedicineChoiceStep from '../screens/OnboardingMedicineChoiceStep'
import OnboardingMedicineSearchStep from '../screens/OnboardingMedicineSearchStep'
import { OnboardingContext } from '../OnboardingContext'

const mockNav = { navigate: jest.fn(), goBack: jest.fn(), popTo: jest.fn(), addListener: jest.fn(() => () => {}) }
const mockRoute: { current: any } = { current: { params: {} } }
const mockShow = jest.fn()
const mockMedicineCreate = jest.fn()
const mockLogEvent = jest.fn()
// Fluxo da busca 2C (testado no sheet): aqui só o contrato com a tela — resultados e `onSelect`.
const mockFlow: { current: any } = { current: null }
const mockFlowOptions: { current: any } = { current: null }

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNav,
  useRoute: () => mockRoute.current,
}))
jest.mock('@medications/hooks/useMedicineSearchFlow', () => ({
  useMedicineSearchFlow: (options) => {
    mockFlowOptions.current = options
    return mockFlow.current
  },
}))
jest.mock('@medications/services/medicineService', () => ({
  medicineService: { create: (...args: any[]) => mockMedicineCreate(...args) },
}))
jest.mock('@shared/components/feedback/Toast', () => ({ useToast: () => ({ show: mockShow }) }))
jest.mock('@platform/analytics/productAnalytics', () => ({
  logEvent: (...args: any[]) => mockLogEvent(...args),
}))
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return {
    SafeAreaView: View,
    SafeAreaProvider: ({ children }) => children,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  }
})

// Rascunho como o leitor/busca devolvem (medicineDraftFromRow): losartana de marca, 50 mg.
function draft(over: Record<string, unknown> = {}) {
  return {
    name: 'Losartana Potássica',
    active_ingredient: 'Losartana Potássica',
    dosage_per_pill: 50,
    dosage_unit: 'mg',
    presentation: 'comprimido',
    laboratory: 'Lab X',
    anvisa_registration: '123456789',
    regulatory_category: 'Similar',
    therapeutic_class: 'Anti-hipertensivos',
    strengthLabel: '50 mg',
    displayLaboratory: 'Lab X',
    boxQuantity: 30,
    doseAmbiguous: false,
    strengthChoices: [],
    isGeneric: false,
    ...over,
  }
}

const AMBIGUOUS = {
  name: 'Amoxicilina + Clavulanato de Potassio',
  active_ingredient: 'Amoxicilina; Clavulanato de Potássio',
  dosage_per_pill: null,
  dosage_unit: null,
  strengthLabel: '500 mg + 125 mg',
  doseAmbiguous: true,
  strengthChoices: [
    { dose: 500, unit: 'mg' },
    { dose: 125, unit: 'mg' },
  ],
  laboratory: null,
  anvisa_registration: null,
  regulatory_category: 'Genérico',
  isGeneric: true,
}

const PALLIATIVE = 'Copie o número escrito na embalagem ou na receita.'

function flow(over: Record<string, unknown> = {}) {
  return {
    query: 'Nimes',
    setQuery: jest.fn(),
    trimmed: 'Nimes',
    results: [{ id: 1, name: 'Nimesulida', activeIngredient: 'Nimesulida' }],
    hint: '1 resultado',
    picked: null,
    presentationStep: null,
    presentationKey: 'ready',
    handleSelect: jest.fn(),
    handleBack: jest.fn(),
    reset: jest.fn(),
    ...over,
  }
}

function withCtx(node) {
  const ctx = {
    medicine: null,
    setMedicine: jest.fn(),
    setMedicineSource: jest.fn(),
    setMedicineIntakeUnit: jest.fn(),
    setMedicineInjectableUse: jest.fn(),
    setMedicineBox: jest.fn(),
    skip: jest.fn(),
    treatment: null,
    setTreatment: jest.fn(),
  }
  return { ui: <OnboardingContext.Provider value={ctx as any}>{node}</OnboardingContext.Provider>, ctx }
}

function renderStep(params: Record<string, unknown> = {}) {
  mockRoute.current = { params }
  const { ui, ctx } = withCtx(<OnboardingMedicineStep />)
  return { ...render(ui), ctx }
}

beforeEach(() => {
  mockRoute.current = { params: {} }
  mockFlow.current = flow()
})

afterEach(() => {
  jest.clearAllMocks()
  jest.clearAllTimers()
})

describe('Escolha (US7 cen. 1 · FR-029)', () => {
  it('a caixa é a ação principal, a busca vem abaixo e o "Pular" fica', () => {
    const r = render(withCtx(<OnboardingMedicineChoiceStep />).ui)
    expect(r.getByText('Ler o código de barras')).toBeTruthy()
    expect(r.getByText('Buscar pelo nome')).toBeTruthy()
    expect(r.getByText('Pular')).toBeTruthy()
  })

  it('o leitor abre no stack do wizard e devolve ao "Confira"', () => {
    const r = render(withCtx(<OnboardingMedicineChoiceStep />).ui)
    fireEvent.press(r.getByLabelText('Ler o código de barras da caixa'))
    expect(mockNav.navigate).toHaveBeenCalledWith('MedicineScan', {
      entryPoint: 'onboarding',
      returnTo: 'OnboardingMedicineForm',
      // Emenda smoke 18/11: "digitar manualmente" no leitor vai ao wizard forma › nome › dosagem.
      manualTo: 'OnboardingMedicinePresentation',
    })
  })

  it('"Buscar pelo nome" abre a busca em tela cheia', () => {
    const r = render(withCtx(<OnboardingMedicineChoiceStep />).ui)
    fireEvent.press(r.getByLabelText('Buscar pelo nome'))
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingMedicineSearch')
  })
})

describe('Busca 2C em tela cheia (US7 cen. 5)', () => {
  it('lista inline, marca o ponto de toque e a escolha vai ao "Confira"', () => {
    const r = render(withCtx(<OnboardingMedicineSearchStep />).ui)
    expect(mockLogEvent).toHaveBeenCalledWith('medicine_search_opened', { surface: 'mobile', entry_point: 'onboarding' })
    fireEvent.press(r.getByLabelText('Nimesulida'))
    expect(mockFlow.current.handleSelect).toHaveBeenCalledWith(expect.objectContaining({ name: 'Nimesulida' }), 0)

    const selection = { anvisaItem: { name: 'Nimesulida' }, cmedDraft: draft({ name: 'Nimesulida' }) }
    act(() => mockFlowOptions.current.onSelect(selection))
    expect(mockNav.popTo).toHaveBeenCalledWith('OnboardingMedicineForm', { searchSelection: selection }, { merge: true })
  })

  // Spec 125 (AC2.0): "Não achei" segue forma › nome › dosagem; o texto da busca vai junto.
  it('"Não achei" abre a escolha da forma levando o texto da busca', () => {
    const r = render(withCtx(<OnboardingMedicineSearchStep />).ui)
    fireEvent.press(r.getByLabelText('Não achei. Digitar à mão'))
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingMedicinePresentation', { query: expect.any(String) })
    expect(mockNav.popTo).not.toHaveBeenCalled()
  })

  it('nome com várias concentrações mostra o passo 2 na mesma tela', () => {
    mockFlow.current = flow({
      presentationStep: { title: 'Nimesulida', options: [], preparing: true, onPick: jest.fn(), onSkip: jest.fn(), onBack: jest.fn() },
    })
    const r = render(withCtx(<OnboardingMedicineSearchStep />).ui)
    expect(r.queryByLabelText('Buscar remédio pelo nome')).toBeNull()
  })
})

describe('"Confira" com a caixa lida (US7 cen. 2 · INV-1)', () => {
  it('smoke 1b #1: Mounjaro com volume do rótulo mostra "Na caixa" 2,5 mg / 0,5 mL (não 1,25)', () => {
    const { getByText, queryByText } = renderStep({
      scanDraft: draft({ name: 'Mounjaro', dosage_per_pill: 5, dosage_unit: 'mg/ml', concentration_volume_ml: 0.5, presentation: 'injetavel', strengthLabel: '2,5 mg/0,5 mL' }),
    })
    expect(getByText(/^2,5 mg ?\/ ?0,5 mL$/)).toBeTruthy()
    expect(queryByText(/1,25/)).toBeNull()
  })

  it('preenche nome/dose/unidade com o selo de origem e não grava nada', () => {
    const { getByDisplayValue, getByText, getByTestId, queryByText } = renderStep({ scanDraft: draft(), scanEan: '7896004778402' })
    expect(getByDisplayValue('Losartana Potássica')).toBeTruthy()
    // 125 (AC3.5): concentração da caixa em só leitura ("Na caixa").
    expect(getByTestId('strength-locked')).toBeTruthy()
    expect(getByText('50 mg')).toBeTruthy()
    expect(getByText('Lido pelo código de barras')).toBeTruthy()
    expect(getByText('Confira o seu remédio')).toBeTruthy()
    expect(queryByText(PALLIATIVE)).toBeNull()
    // 125 (AC1.0): remédio identificado ⇒ "Pular" some; a saída é "Terminar depois".
    expect(queryByText('Pular')).toBeNull()
    expect(getByText('Terminar depois')).toBeTruthy()
    expect(mockMedicineCreate).not.toHaveBeenCalled()
  })

  it('"Continuar" só guarda no contexto, com lab e registro da caixa (0 gravações antes do passo 3)', () => {
    const { getByText, ctx } = renderStep({ scanDraft: draft() })
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicine).toHaveBeenCalledTimes(1)
    expect(ctx.setMedicine.mock.calls[0][0]).toMatchObject({
      name: 'Losartana Potássica',
      dosage_per_pill: '50',
      dosage_unit: 'mg',
      laboratory: 'Lab X',
      anvisa_registration: '123456789',
    })
    expect(ctx.setMedicine.mock.calls[0][0]).not.toHaveProperty('ean')
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingTreatment')
    expect(mockMedicineCreate).not.toHaveBeenCalled()
  })

  it('"Trocar" volta à escolha do caminho', () => {
    const { getByLabelText } = renderStep({ scanDraft: draft() })
    fireEvent.press(getByLabelText('Trocar remédio'))
    expect(mockNav.popTo).toHaveBeenCalledWith('OnboardingMedicine')
  })
})

describe('composto ambíguo (US7 cen. 3 · INV-2)', () => {
  it('dose vazia + escolha de 1 toque; sem escolha não avança', () => {
    const { getByText, getByLabelText, ctx } = renderStep({ scanDraft: draft(AMBIGUOUS) })
    expect(getByText('Este remédio junta mais de uma substância')).toBeTruthy()
    expect(getByText('Na embalagem: 500 mg + 125 mg')).toBeTruthy()
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicine).not.toHaveBeenCalled()
    expect(mockShow).toHaveBeenCalledWith('Escolha a concentração do remédio.', { variant: 'error' })

    fireEvent.press(getByLabelText('Usar 500 mg'))
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicine.mock.calls[0][0]).toMatchObject({ dosage_per_pill: '500', dosage_unit: 'mg' })
  })
})

describe('"Confira" com a escolha da busca (US7 cen. 5)', () => {
  it('com a embalagem escolhida, a concentração chega preenchida e a dica paliativa some', () => {
    const { getByDisplayValue, getByText, getByTestId, queryByText } = renderStep({
      searchSelection: { anvisaItem: { name: 'Losartana Potássica', regulatoryCategory: 'Similar' }, cmedDraft: draft() },
    })
    // 125 (AC3.5): concentração da caixa em só leitura ("Na caixa").
    expect(getByTestId('strength-locked')).toBeTruthy()
    expect(getByText('50 mg')).toBeTruthy()
    expect(getByText('Preenchido pela lista da ANVISA')).toBeTruthy()
    expect(queryByText(PALLIATIVE)).toBeNull()
  })

  it('sem embalagem (offline): preenche nome + forma única e a dica fica', () => {
    const { getByDisplayValue, getByText, ctx } = renderStep({
      searchSelection: { anvisaItem: { name: 'Dipirona', regulatoryCategory: 'Generico', forms: ['comprimido'] } },
    })
    expect(getByDisplayValue('Dipirona')).toBeTruthy()
    expect(getByText(PALLIATIVE)).toBeTruthy()
    expect(ctx.setMedicine).not.toHaveBeenCalled()
  })
})

describe('"Confira" em branco (fallback de caixa/busca que não serviram)', () => {
  it('sem selo, com a dica e o "Pular"', () => {
    const { getByText, queryByText } = renderStep({ manualEntry: 1 })
    expect(getByText('Seu primeiro remédio')).toBeTruthy()
    expect(queryByText('Lido pelo código de barras')).toBeNull()
    expect(getByText(PALLIATIVE)).toBeTruthy()
    expect(getByText('Pular')).toBeTruthy()
  })
})

describe('telemetria do 1º remédio (TRACKING_PLAN §5.3)', () => {
  it('caixa: "Continuar" emite scan_confirmed 1× e marca source scan', () => {
    const { getByText, ctx } = renderStep({ scanDraft: draft() })
    fireEvent.press(getByText('Continuar'))
    fireEvent.press(getByText('Continuar'))
    const confirmed = mockLogEvent.mock.calls.filter(([n]) => n === 'scan_confirmed')
    // 125 (AC3.5): dose da caixa travada no onboarding ⇒ dose_edited só pode ser false aqui.
    expect(confirmed).toEqual([['scan_confirmed', { surface: 'mobile', used_existing: false, dose_edited: false }]])
    expect(ctx.setMedicineSource).toHaveBeenLastCalledWith('scan')
  })

  it('busca: source anvisa_search, sem scan_confirmed', () => {
    const { getByText, ctx } = renderStep({
      searchSelection: { anvisaItem: { name: 'Losartana Potássica', regulatoryCategory: 'Similar' }, cmedDraft: draft() },
    })
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicineSource).toHaveBeenCalledWith('anvisa_search')
    expect(mockLogEvent.mock.calls.map(([n]) => n)).not.toContain('scan_confirmed')
  })

  it('em branco: source manual', () => {
    const { getByText, getByLabelText, getByTestId, ctx } = renderStep({ manualEntry: 1 })
    fireEvent.changeText(getByLabelText('Nome do remédio'), 'Remédio X')
    fireEvent.changeText(getByLabelText('Concentração'), '10')
    fireEvent.press(getByTestId('presentation-chip-comprimido'))
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicineSource).toHaveBeenCalledWith('manual')
  })

  it('"Não achei" emite medicine_search_dismissed com exit manual', () => {
    const r = render(withCtx(<OnboardingMedicineSearchStep />).ui)
    fireEvent.press(r.getByLabelText('Não achei. Digitar à mão'))
    expect(mockLogEvent).toHaveBeenCalledWith('medicine_search_dismissed', {
      surface: 'mobile',
      had_query: true,
      step: 'search',
      exit: 'manual',
    })
  })
})

describe('unidade da tomada levada ao Tratamento (066 E, C-7)', () => {
  it('caixa de colírio: a unidade da caixa (gotas) vai para o wizard', () => {
    const { getByText, ctx } = renderStep({
      scanDraft: draft({ dosage_per_pill: 3, dosage_unit: 'mg/ml', presentation: 'liquido', intake_unit: 'gotas' }),
    })
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicineIntakeUnit).toHaveBeenCalledWith('gotas')
  })

  it('GLP-1 injetável: a unidade da caixa (mg) vai para o wizard', () => {
    const { getByText, ctx } = renderStep({
      scanDraft: draft({ dosage_per_pill: 3, dosage_unit: 'mg/ml', presentation: 'liquido', intake_unit: 'mg' }),
    })
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicineIntakeUnit).toHaveBeenLastCalledWith('mg')
  })

  it('125 1b: a caixa (unidade + atalhos de dose) vai ao contexto', () => {
    const { getByText, ctx } = renderStep({
      scanDraft: draft({ dosage_per_pill: 5, dosage_unit: 'mg/ml', presentation: 'injetavel', intake_unit: 'mg', boxContainer: 'seringa_preenchida', boxVolumeMl: 0.5, dialDoses: [] }),
    })
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicineBox).toHaveBeenLastCalledWith({ dosageUnit: 'mg/ml', dialDoses: [] })
  })

  it('comprimido: sem unidade (null)', () => {
    const { getByText, ctx } = renderStep({ scanDraft: draft({ intake_unit: null }) })
    fireEvent.press(getByText('Continuar'))
    expect(ctx.setMedicineIntakeUnit).toHaveBeenCalledWith(null)
  })
})
