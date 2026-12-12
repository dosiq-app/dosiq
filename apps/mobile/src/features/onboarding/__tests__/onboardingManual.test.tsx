// onboardingManual.test.tsx — caminho manual forma › nome › dosagem (spec 125, AC2.0/AC2.1/AC2.1b/AC2.6, PO-125-3/4).
import React from 'react'
import { render, fireEvent, act } from '@testing-library/react-native'
import OnboardingPresentationStep from '../screens/OnboardingPresentationStep'
import OnboardingNameStep from '../screens/OnboardingNameStep'
import OnboardingStrengthStep from '../screens/OnboardingStrengthStep'
import { OnboardingContext } from '../OnboardingContext'

const mockNav = { navigate: jest.fn(), goBack: jest.fn(), popTo: jest.fn(), addListener: jest.fn(() => () => {}) }
const mockRoute: { current: any } = { current: { params: {} } }
const mockShow = jest.fn()
const mockActivate = jest.fn()

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNav,
  useRoute: () => mockRoute.current,
}))
jest.mock('@shared/components/feedback/Toast', () => ({ useToast: () => ({ show: mockShow }) }))
jest.mock('@medications/hooks/useCatalogSuggestionSheet', () => ({
  useCatalogSuggestionSheet: () => ({
    field: null,
    activate: mockActivate,
    bindChange: (handler) => (name, value) => handler(name, value),
  }),
}))
jest.mock('@medications/components/CatalogSuggestionList', () => ({ CatalogFieldSuggestions: () => null }))
const mockDb: { current: { items: any[] | null; isLoading: boolean } } = { current: { items: null, isLoading: false } }
jest.mock('@shared/hooks/useMedicineDatabase', () => ({ useMedicineDatabase: () => mockDb.current }))
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native')
  return { SafeAreaView: View, SafeAreaProvider: ({ children }) => children, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }
})

function ctx(over: Record<string, unknown> = {}) {
  return {
    medicine: null,
    setMedicine: jest.fn(),
    setMedicineSource: jest.fn(),
    setMedicineIntakeUnit: jest.fn(),
    medicineInjectableUse: null,
    setMedicineInjectableUse: jest.fn(),
    skip: jest.fn(),
    finishLater: jest.fn(),
    ...over,
  }
}

function renderWith(ui: React.ReactElement, params: Record<string, unknown>, c = ctx()) {
  mockRoute.current = { params }
  return { ...render(<OnboardingContext.Provider value={c as any}>{ui}</OnboardingContext.Provider>), c }
}

afterEach(() => {
  mockDb.current = { items: null, isLoading: false }
  jest.clearAllMocks()
  jest.clearAllTimers()
})

describe('F-2 forma (AC2.1)', () => {
  it('7 chips sem pré-seleção; Continuar só após a escolha; leva o texto da busca', () => {
    const { getByTestId, getByText } = renderWith(<OnboardingPresentationStep />, { query: 'lipoless' })
    const all = ['comprimido', 'capsula', 'liquido', 'injetavel', 'pomada', 'spray', 'outro']
    for (const p of all) expect(getByTestId(`presentation-chip-${p}`).props.accessibilityState).toMatchObject({ checked: false })
    fireEvent.press(getByText('Continuar'))
    expect(mockNav.navigate).not.toHaveBeenCalled()
    fireEvent.press(getByTestId('presentation-chip-injetavel'))
    fireEvent.press(getByText('Continuar'))
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingMedicineName', { presentation: 'injetavel', query: 'lipoless' })
  })

  it('ainda sem remédio: "Pular" do topo continua (AC1.3)', () => {
    const { getByText, c } = renderWith(<OnboardingPresentationStep />, {})
    fireEvent.press(getByText('Pular'))
    expect(c.skip).toHaveBeenCalledWith(1)
  })
})

describe('F-3 nome (AC2.1b)', () => {
  it('vem com o texto da busca, roda a sugestão e segue à mão para a dosagem', () => {
    const { getByText, queryByText } = renderWith(<OnboardingNameStep />, { presentation: 'injetavel', query: 'lipoless' })
    expect(mockActivate).toHaveBeenCalledWith('name')
    expect(queryByText('Pular')).toBeNull()
    fireEvent.press(getByText('Continuar com "lipoless"'))
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingMedicineStrength', { presentation: 'injetavel', name: 'lipoless' })
  })

  it('pomada não tem dosagem: grava nome + forma + un e vai ao tratamento (C-3)', () => {
    const { getByText, c } = renderWith(<OnboardingNameStep />, { presentation: 'pomada', query: 'Nebacetin' })
    fireEvent.press(getByText('Continuar com "Nebacetin"'))
    expect(c.setMedicine).toHaveBeenCalledWith(expect.objectContaining({ name: 'Nebacetin', presentation: 'pomada', dosage_unit: 'un' }))
    expect(c.setMedicineSource).toHaveBeenCalledWith('manual')
    expect(c.setMedicineIntakeUnit).toHaveBeenCalledWith(null)
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingTreatment')
  })
})

describe('F-4 dosagem (AC2.6, C-2)', () => {
  it('injetável: pergunta de uso primeiro, nada marcado, sem unidades e sem avanço (PO-141-1)', () => {
    const { getByTestId, queryByTestId, getByText, c } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'X' })
    for (const u of ['inteiro', 'divide']) expect(getByTestId(`injectable-use-${u}`).props.accessibilityState).toMatchObject({ checked: false })
    for (const u of ['mg/ml', 'ui/ml', 'mg', 'ui', 'mcg']) expect(queryByTestId(`unit-chip-${u}`)).toBeNull()
    fireEvent.press(getByText('Continuar'))
    fireEvent.press(getByText('Terminar depois'))
    expect(mockNav.navigate).not.toHaveBeenCalled()
    expect(c.finishLater).not.toHaveBeenCalled()
  })

  it('outras formas não têm a pergunta (D5)', () => {
    const { queryByTestId } = renderWith(<OnboardingStrengthStep />, { presentation: 'comprimido', name: 'X' })
    expect(queryByTestId('injectable-use')).toBeNull()
  })

  it('uso inteiro: mg, mcg e UI, sem "número depois da barra"; título fixo e dica abaixo do label (PO-141-2)', () => {
    const { getByTestId, queryByTestId, getByText, queryByText } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'X' })
    fireEvent.press(getByTestId('injectable-use-inteiro'))
    for (const u of ['mg', 'mcg', 'ui']) expect(getByTestId(`unit-chip-${u}`).props.accessibilityState).toMatchObject({ checked: false })
    for (const u of ['mg/ml', 'ui/ml']) expect(queryByTestId(`unit-chip-${u}`)).toBeNull()
    expect(queryByTestId('volume-shortcut')).toBeNull()
    expect(getByText('Qual é a dosagem?')).toBeTruthy()
    expect(getByText('Ex.: na caixa está "2,5 mg" — digite 2,5.')).toBeTruthy()
    expect(queryByText(/receita/)).toBeNull()
  })

  it('uso inteiro + 2,5 mg grava mg (não mg/mL); mcg também conta aplicações (PO-141-2/3)', () => {
    for (const unit of ['mg', 'mcg']) {
      const { getByText, getByLabelText, getByTestId, c, unmount } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'TG' })
      fireEvent.press(getByTestId('injectable-use-inteiro'))
      fireEvent.changeText(getByLabelText('Dosagem'), '2,5')
      fireEvent.press(getByTestId(`unit-chip-${unit}`))
      fireEvent.press(getByText('Continuar'))
      expect(c.setMedicine).toHaveBeenCalledWith(expect.objectContaining({ dosage_unit: unit, dosage_per_pill: '2.5', concentration_volume_ml: '' }))
      expect(c.setMedicineIntakeUnit).toHaveBeenCalledWith(null)
      expect(c.setMedicineInjectableUse).toHaveBeenCalledWith('inteiro')
      unmount()
    }
  })

  it('divide: só mg/mL e UI/mL, com o atalho do número depois da barra (PO-141-4)', () => {
    const { getByTestId, queryByTestId } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'X' })
    fireEvent.press(getByTestId('injectable-use-divide'))
    for (const u of ['mg/ml', 'ui/ml']) expect(getByTestId(`unit-chip-${u}`)).toBeTruthy()
    for (const u of ['mg', 'ui', 'mcg']) expect(queryByTestId(`unit-chip-${u}`)).toBeNull()
    fireEvent.press(getByTestId('unit-chip-mg/ml'))
    expect(getByTestId('volume-shortcut')).toBeTruthy()
  })

  it('trocar a resposta limpa unidade e volume (PO-141-10)', () => {
    const { getByText, getByLabelText, getByTestId, c } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'TG' })
    fireEvent.press(getByTestId('injectable-use-divide'))
    fireEvent.changeText(getByLabelText('Dosagem'), '15')
    fireEvent.press(getByTestId('unit-chip-mg/ml'))
    fireEvent.press(getByTestId('volume-shortcut'))
    fireEvent.changeText(getByLabelText('Número depois da barra (mL)'), '0,5')
    fireEvent.press(getByTestId('injectable-use-inteiro'))
    for (const u of ['mg', 'mcg', 'ui']) expect(getByTestId(`unit-chip-${u}`).props.accessibilityState).toMatchObject({ checked: false })
    fireEvent.press(getByText('Continuar'))
    expect(mockShow).toHaveBeenLastCalledWith('Escolha a unidade da dosagem.', { variant: 'error' })
    fireEvent.press(getByTestId('unit-chip-mg'))
    fireEvent.press(getByText('Continuar'))
    expect(c.setMedicine).toHaveBeenCalledWith(expect.objectContaining({ dosage_unit: 'mg', concentration_volume_ml: '' }))
  })

  it('subtítulo da dosagem aponta para a caixa, não para a receita (PO-141-5)', () => {
    const { getByText, queryByText } = renderWith(<OnboardingStrengthStep />, { presentation: 'comprimido', name: 'X' })
    expect(getByText('O número escrito na caixa ou no frasco.')).toBeTruthy()
    expect(queryByText(/receita/)).toBeNull()
  })

  it('sem número ou sem unidade não segue', () => {
    const { getByText, getByLabelText } = renderWith(<OnboardingStrengthStep />, { presentation: 'comprimido', name: 'X' })
    fireEvent.press(getByText('Continuar'))
    expect(mockShow).toHaveBeenCalledWith('Digite o valor da dosagem.', { variant: 'error' })
    fireEvent.changeText(getByLabelText('Dosagem'), '50')
    fireEvent.press(getByText('Continuar'))
    expect(mockShow).toHaveBeenLastCalledWith('Escolha a unidade da dosagem.', { variant: 'error' })
    expect(mockNav.navigate).not.toHaveBeenCalled()
  })

  it('injetável mg/mL: forma injetável preservada, tomada em mg', () => {
    const { getByText, getByLabelText, getByTestId, c } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'Ozempic' })
    fireEvent.press(getByTestId('injectable-use-divide'))
    fireEvent.changeText(getByLabelText('Dosagem'), '1,34')
    fireEvent.press(getByTestId('unit-chip-mg/ml'))
    fireEvent.press(getByText('Continuar'))
    expect(c.setMedicine).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ozempic', presentation: 'injetavel', dosage_unit: 'mg/ml', dosage_per_pill: '1.34' }))
    expect(c.setMedicineIntakeUnit).toHaveBeenCalledWith('mg')
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingTreatment')
  })

  it('injetável em mg por caneta: tomada em aplicações (intake null)', () => {
    const { getByText, getByLabelText, getByTestId, c } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'Mounjaro' })
    fireEvent.press(getByTestId('injectable-use-inteiro'))
    fireEvent.changeText(getByLabelText('Dosagem'), '2,5')
    fireEvent.press(getByTestId('unit-chip-mg'))
    fireEvent.press(getByText('Continuar'))
    expect(c.setMedicine).toHaveBeenCalledWith(expect.objectContaining({ presentation: 'injetavel', dosage_unit: 'mg' }))
    expect(c.setMedicineIntakeUnit).toHaveBeenCalledWith(null)
  })

  it('/mL: número depois da barra só pelo atalho; 20 mL avisa sem bloquear (AC3.4)', () => {
    const { getByText, getByLabelText, getByTestId, queryByLabelText, c } = renderWith(<OnboardingStrengthStep />, { presentation: 'liquido', name: 'Amplictil' })
    fireEvent.changeText(getByLabelText('Dosagem'), '40')
    fireEvent.press(getByTestId('unit-chip-mg/ml'))
    expect(queryByLabelText('Número depois da barra (mL)')).toBeNull()
    fireEvent.press(getByTestId('volume-shortcut'))
    fireEvent.changeText(getByLabelText('Número depois da barra (mL)'), '20')
    expect(getByTestId('volume-warning').props.children).toBe('20 mL parece o tamanho do frasco. Confira a concentração na caixa: o número depois da barra costuma ser bem menor.')
    fireEvent.press(getByText('Continuar'))
    expect(c.setMedicine).toHaveBeenCalledWith(expect.objectContaining({ presentation: 'liquido', concentration_volume_ml: '20' }))
    expect(c.setMedicineIntakeUnit).toHaveBeenCalledWith('gotas')
  })

  it('Terminar depois com dosagem completa ⇒ remédio no contexto e consentimento medicine_only (AC1.1, C-1)', () => {
    const { getByText, getByLabelText, getByTestId, c } = renderWith(<OnboardingStrengthStep />, { presentation: 'comprimido', name: 'Losartana' })
    fireEvent.changeText(getByLabelText('Dosagem'), '50')
    fireEvent.press(getByTestId('unit-chip-mg'))
    fireEvent.press(getByText('Terminar depois'))
    expect(c.setMedicine).toHaveBeenCalledWith(expect.objectContaining({ name: 'Losartana', dosage_unit: 'mg' }))
    expect(c.finishLater).toHaveBeenCalledWith(1, 'medicine_only')
    expect(mockNav.navigate).not.toHaveBeenCalled()
  })

  it('Terminar depois sem dosagem não sai (Zod exige unidade — C-1)', () => {
    const { getByText, c } = renderWith(<OnboardingStrengthStep />, { presentation: 'comprimido', name: 'Losartana' })
    fireEvent.press(getByText('Terminar depois'))
    expect(c.finishLater).not.toHaveBeenCalled()
  })
})

describe('"Confira" sem caixa (AC3.5 boundary)', () => {
  it('à mão o campo continua editável (a trava é só da caixa)', () => {
    // Coberto pelo F-4: OnboardingStrengthStep sempre edita; aqui garantimos que a trava exige caixa.
    const { getByLabelText, queryByTestId } = renderWith(<OnboardingStrengthStep />, { presentation: 'comprimido', name: 'X' })
    expect(queryByTestId('strength-locked')).toBeNull()
    expect(getByLabelText('Dosagem')).toBeTruthy()
  })
})

describe('F-3 princípio ativo opcional (spec 141, PO-141-7/8)', () => {
  const DB = [
    { name: 'Mounjaro', activeIngredient: 'Tirzepatida' },
    { name: 'Zepbound', activeIngredient: 'tirzepatida' },
    { name: 'Ozempic', activeIngredient: 'Semaglutida' },
  ]
  const typeIngredient = (utils, text: string) => {
    fireEvent.changeText(utils.getByLabelText('Qual o princípio ativo? (opcional)'), text)
    act(() => { jest.advanceTimersByTime(200) })
  }
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('avança vazio, sem parâmetro de ativo', () => {
    const utils = renderWith(<OnboardingNameStep />, { presentation: 'injetavel', query: 'TG' })
    fireEvent.press(utils.getByText('Continuar com "TG"'))
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingMedicineStrength', { presentation: 'injetavel', name: 'TG' })
  })

  it('"Tizerpartida" sugere Tirzepatida uma vez; o toque só preenche o texto e segue sem vínculo', () => {
    mockDb.current = { items: DB, isLoading: false }
    const utils = renderWith(<OnboardingNameStep />, { presentation: 'injetavel', query: 'TG' })
    typeIngredient(utils, 'Tizerpartida')
    expect(utils.getAllByLabelText('Usar Tirzepatida')).toHaveLength(1)
    fireEvent.press(utils.getByLabelText('Usar Tirzepatida'))
    expect(utils.queryByTestId('ingredient-suggestions')).toBeNull()
    expect(utils.getByLabelText('Qual o princípio ativo? (opcional)').props.value).toBe('Tirzepatida')
    expect(mockNav.navigate).not.toHaveBeenCalled()
    fireEvent.press(utils.getByText('Continuar com "TG"'))
    expect(mockNav.navigate).toHaveBeenCalledWith('OnboardingMedicineStrength', { presentation: 'injetavel', name: 'TG', activeIngredient: 'Tirzepatida' })
  })

  it('base carregando ou indisponível: texto livre, sem lista, spinner nem erro', () => {
    for (const db of [{ items: null, isLoading: true }, { items: null, isLoading: false }]) {
      mockDb.current = db
      const utils = renderWith(<OnboardingNameStep />, { presentation: 'injetavel', query: 'TG' })
      typeIngredient(utils, 'tirzepatida')
      expect(utils.queryByTestId('ingredient-suggestions')).toBeNull()
      expect(utils.queryByRole('progressbar')).toBeNull()
      expect(utils.queryByRole('alert')).toBeNull()
      expect(utils.getByLabelText('Qual o princípio ativo? (opcional)').props.value).toBe('tirzepatida')
      utils.unmount()
    }
  })

  it('ativo chega ao remédio como texto; não puxa dose, forma nem registro (INV-5)', () => {
    const utils = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'TG', activeIngredient: 'Tirzepatida' })
    expect(utils.getByTestId('injectable-use-inteiro').props.accessibilityState).toMatchObject({ checked: false })
    fireEvent.press(utils.getByTestId('injectable-use-inteiro'))
    fireEvent.changeText(utils.getByLabelText('Dosagem'), '2,5')
    fireEvent.press(utils.getByTestId('unit-chip-mg'))
    fireEvent.press(utils.getByText('Continuar'))
    const saved = utils.c.setMedicine.mock.calls[0][0]
    expect(saved).toMatchObject({ active_ingredient: 'Tirzepatida', presentation: 'injetavel', dosage_unit: 'mg', dosage_per_pill: '2.5' })
    expect(saved.anvisa_registration).toBeUndefined()
    expect(saved.therapeutic_class_code).toBeUndefined()
  })

  it('pomada (sem dosagem) grava o ativo direto', () => {
    const utils = renderWith(<OnboardingNameStep />, { presentation: 'pomada', query: 'Pomada X' })
    fireEvent.changeText(utils.getByLabelText('Qual o princípio ativo? (opcional)'), ' Neomicina ')
    fireEvent.press(utils.getByText('Continuar com "Pomada X"'))
    expect(utils.c.setMedicine).toHaveBeenCalledWith(expect.objectContaining({ active_ingredient: 'Neomicina' }))
    expect(utils.c.setMedicineInjectableUse).toHaveBeenCalledWith(null)
  })
})

describe('ir e voltar no wizard guarda o que foi digitado', () => {
  it('dosagem: sair pela volta guarda o rascunho; reabrir com a mesma forma preenche', () => {
    const setStrengthDraft = jest.fn()
    const { getByTestId, getByLabelText, unmount } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'X' }, ctx({ setStrengthDraft }))
    fireEvent.press(getByTestId('injectable-use-divide'))
    fireEvent.changeText(getByLabelText('Dosagem'), '15')
    fireEvent.press(getByTestId('unit-chip-mg/ml'))
    const beforeRemove = (mockNav.addListener.mock.calls as any[]).filter((c) => c[0] === 'beforeRemove').pop()[1]
    beforeRemove()
    expect(setStrengthDraft).toHaveBeenLastCalledWith(expect.objectContaining({ presentation: 'injetavel', injectableUse: 'divide', dosage_per_pill: '15', dosage_unit: 'mg/ml' }))
    unmount()
    const draft = setStrengthDraft.mock.calls.at(-1)[0]
    const again = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'X' }, ctx({ strengthDraft: draft, setStrengthDraft }))
    expect(again.getByTestId('injectable-use-divide').props.accessibilityState).toMatchObject({ checked: true })
    expect(again.getByDisplayValue('15')).toBeTruthy()
  })

  it('dosagem: rascunho de outra forma não preenche', () => {
    const draft = { presentation: 'liquido', injectableUse: null, dosage_per_pill: '15', dosage_unit: 'mg/ml', concentration_volume_ml: '' }
    const { queryByDisplayValue } = renderWith(<OnboardingStrengthStep />, { presentation: 'injetavel', name: 'X' }, ctx({ strengthDraft: draft }))
    expect(queryByDisplayValue('15')).toBeNull()
  })

  it('princípio ativo: reabre com o rascunho do fluxo', () => {
    const { getByDisplayValue } = renderWith(<OnboardingNameStep />, { presentation: 'injetavel', query: 'TG' }, ctx({ ingredientDraft: 'Tirzepatida', setIngredientDraft: jest.fn() }))
    expect(getByDisplayValue('Tirzepatida')).toBeTruthy()
  })
})
