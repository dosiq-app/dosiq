import { render, fireEvent, waitFor } from '@testing-library/react-native'
import { classifyCoherence } from '@dosiq/core'

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native')
  return { SafeAreaView: View }
})
jest.mock('@navigation/navigateCrossTab', () => ({ navigateCrossTab: jest.fn() }))
const mockFocused = { value: true }
jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), useIsFocused: () => mockFocused.value }))
// Mutações canônicas (cache + alarmes); `undefined` = falhou (a mutação já mostrou o toast).
const mockProtocolUpdate = jest.fn((..._a: any[]): Promise<any> => Promise.resolve({ id: 'p1' }))
const mockMedicineUpdate = jest.fn((..._a: any[]): Promise<any> => Promise.resolve({ id: 'm1' }))
jest.mock('@treatments/hooks/useProtocolMutation', () => ({ useProtocolMutation: () => ({ update: mockProtocolUpdate }) }))
jest.mock('@medications/hooks/useMedicineMutation', () => ({ useMedicineMutation: () => ({ update: mockMedicineUpdate }) }))
jest.mock('@treatments/components/WeekdaySelector', () => () => null)
jest.mock('@shared/components/form/FormTimePicker', () => () => null)
// 2a
const mockShow = jest.fn()
jest.mock('@shared/components/feedback/Toast', () => ({ useToast: () => ({ show: mockShow }) }))
const mockStockTotal = jest.fn((_id: string): Promise<any> => Promise.resolve(2960))
jest.mock('@stock/services/stockService', () => ({ stockService: { getTotalQuantity: (id: string) => mockStockTotal(id) } }))
const mockGetById = jest.fn((id: string): Promise<any> => Promise.resolve({ id, name: 'Ozempic', laboratory: 'Novo' }))
jest.mock('@medications/services/medicineService', () => ({ medicineService: { getById: (id: string) => mockGetById(id) } }))
// O sheet real tem índice/Modal: aqui só a ponte — expõe as props e devolve a escolha por um botão.
const mockSheetProps: { current: any } = { current: null }
jest.mock('@medications/components/MedicineAnvisaSheet', () => {
  const { Pressable, Text } = jest.requireActual('react-native')
  return {
    MedicineAnvisaSheet: (props: any) => {
      mockSheetProps.current = props
      return (
        <>
          <Pressable testID="sheet-pick" onPress={() => props.onSelect({ anvisaItem: {}, cmedDraft: (globalThis as any).__draft })}><Text>pick</Text></Pressable>
          <Pressable testID="sheet-close" onPress={props.onClose}><Text>close</Text></Pressable>
        </>
      )
    },
  }
})

const mockLogEvent = jest.fn()
jest.mock('@platform/analytics/productAnalytics', () => ({ logEvent: (...a: any[]) => mockLogEvent(...a) }))

import TodaySetupSlot from '../TodaySetupSlot'

const TODAY = '2026-11-19'
const MOUNJARO = [5, 10].map((d) => ({ d, u: 'mg/ml', lv: 0.5, dd: [] as number[] })) as any
const mj = { id: 'm1', name: 'Mounjaro', presentation: 'injetavel', dosage_per_pill: 5, dosage_unit: 'mg/ml', concentration_volume_ml: 0.5 }
const p = { id: 'p1', medicine_id: 'm1', medicine: mj, frequency: 'semanal', weekdays: ['terça'], time_schedule: ['08:00'], dosage_per_intake: 1, intake_unit: 'mg', start_date: TODAY }

function setup(over: any = {}) {
  return {
    card: { kind: 'confira', protocolId: 'p1', verdict: classifyCoherence(p, mj, MOUNJARO) },
    protocol: p, medicine: mj, scheduleConfirmed: false, entries: MOUNJARO,
    confirmCoherence: jest.fn(() => Promise.resolve()), confirmSchedule: jest.fn(() => Promise.resolve()),
    ...over,
  } as any
}
const renderSlot = (s: any, refresh = jest.fn()) => ({
  refresh,
  ...render(<TodaySetupSlot setup={s} protocols={[p, { id: 'p2', medicine_id: 'm1' }]} today={TODAY} nowTime="10:00" refresh={refresh} />),
})


afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers() })

const ALLOWED = new Set(['choice', 'unit_class', 'answer', 'slots_count', 'surface', 'entry_point', 'treatment_id'])
function assertAllowlisted() {
  for (const [, props] of mockLogEvent.mock.calls) {
    for (const [k, v] of Object.entries(props ?? {})) {
      expect(ALLOWED.has(k)).toBe(true)
      expect(String(v)).not.toMatch(/semaglut|tirzepat|liraglut|mounjaro|ozempic/i)
    }
  }
}

const legacy = { ...p, dosage_per_intake: 2.5, intake_unit: null }
const lipoless = { id: 'm9', name: 'Lipoless', presentation: 'injetavel', dosage_per_pill: 5, dosage_unit: 'mg/ml', therapeutic_class_code: null, anvisa_registration: null }

describe('TodaySetupSlot — perguntas da fatia B', () => {
  it('PO-135-10: "2,5 mg" grava só a unidade, o número fica', async () => {
    const r = renderSlot(setup({ card: { kind: 'unidade', protocolId: 'p1' }, protocol: legacy, keepCountUnit: jest.fn(() => Promise.resolve()) }))
    fireEvent.press(r.getByTestId('setup-unit-mass'))
    await waitFor(() => expect(mockProtocolUpdate).toHaveBeenCalledWith('p1', { intake_unit: 'mg' }, { previous: legacy }))
    await waitFor(() => expect(r.refresh).toHaveBeenCalled())
    expect(mockLogEvent).toHaveBeenCalledWith('setup_dose_unit_answered', { surface: 'mobile', unit_class: 'mass', treatment_id: 'p1' })
    assertAllowlisted()
  })

  it('PO-135-10: "aplicações" não grava no banco, só some a pergunta', async () => {
    const keepCountUnit = jest.fn(() => Promise.resolve())
    const r = renderSlot(setup({ card: { kind: 'unidade', protocolId: 'p1' }, protocol: legacy, keepCountUnit }))
    fireEvent.press(r.getByTestId('setup-unit-count'))
    await waitFor(() => expect(keepCountUnit).toHaveBeenCalled())
    expect(mockProtocolUpdate).not.toHaveBeenCalled()
    assertAllowlisted()
  })

  it('PO-135-12: card de frequência não propõe valor; "Está certo" dispensa', async () => {
    const keepFrequency = jest.fn(() => Promise.resolve())
    const r = renderSlot(setup({ card: { kind: 'frequencia', protocolId: 'p1', contradiction: 'not_weekly' }, keepFrequency }))
    expect(r.queryByText(/semana|semanal|1 vez|dias/i)).toBeNull()
    fireEvent.press(r.getByTestId('setup-frequency-keep'))
    expect(keepFrequency).toHaveBeenCalled()
  })

  it('PO-135-11 / PO-SEC-135-2: "Não é" → princípio; grava só princípio + classe, sem marca na tela', async () => {
    const dismissLink = jest.fn(() => Promise.resolve())
    const r = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, medicine: lipoless, linkMatches: [{ name: 'Lipless', forms: ['injetavel'] }], dismissLink }))
    fireEvent.press(r.getByTestId('setup-link-dismiss'))
    expect(dismissLink).not.toHaveBeenCalled()
    expect(r.getByTestId('setup-card-molecula')).toBeTruthy()
    expect(r.queryByText(/mounjaro|ozempic|wegovy|zepbound|lipless/i)).toBeNull()
    fireEvent.press(r.getByTestId('setup-molecule-tirzepatida'))
    await waitFor(() => expect(mockMedicineUpdate).toHaveBeenCalledWith('m9', { active_ingredient: 'Tirzepatida', therapeutic_class_code: 'A10S' }))
    await waitFor(() => expect(dismissLink).toHaveBeenCalled())
    expect(mockLogEvent).toHaveBeenCalledWith('setup_molecule_declared', { surface: 'mobile', choice: 'declared' })
    assertAllowlisted()
  })

  it('"Outro / não sei" não grava nada; falha na gravação mantém o convite', async () => {
    const dismissLink = jest.fn(() => Promise.resolve())
    const r = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, medicine: lipoless, linkMatches: [{ name: 'Lipless' }], dismissLink }))
    fireEvent.press(r.getByTestId('setup-link-dismiss'))
    fireEvent.press(r.getByTestId('setup-molecule-unknown'))
    await waitFor(() => expect(dismissLink).toHaveBeenCalled())
    expect(mockMedicineUpdate).not.toHaveBeenCalled()
    expect(mockLogEvent).toHaveBeenCalledWith('setup_molecule_declared', { surface: 'mobile', choice: 'unknown' })

    mockMedicineUpdate.mockResolvedValueOnce(undefined)
    const dismiss2 = jest.fn(() => Promise.resolve())
    const r2 = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, medicine: lipoless, linkMatches: [{ name: 'Lipless' }], dismissLink: dismiss2 }))
    fireEvent.press(r2.getByTestId('setup-link-dismiss'))
    fireEvent.press(r2.getByTestId('setup-molecule-semaglutida'))
    await waitFor(() => expect(mockMedicineUpdate).toHaveBeenCalled())
    expect(dismiss2).not.toHaveBeenCalled()
  })

  it('injetável diário cujo candidato não é das moléculas oferecidas (ex.: insulina): "Não é" dispensa direto', () => {
    const dismissLink = jest.fn(() => Promise.resolve())
    const daily = { ...p, frequency: 'diário', weekdays: [] }
    const r = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, protocol: daily, medicine: lipoless, linkMatches: [{ name: 'Lantus', activeIngredient: 'Insulina Glargina' }], dismissLink }))
    fireEvent.press(r.getByTestId('setup-link-dismiss'))
    expect(dismissLink).toHaveBeenCalled()
    expect(r.queryByTestId('setup-card-molecula')).toBeNull()
  })

  it('princípio já informado (ex.: onboarding) sem classe: "Não é" dispensa direto, sem perguntar de novo', () => {
    const dismissLink = jest.fn(() => Promise.resolve())
    const r = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, medicine: { ...lipoless, active_ingredient: 'Tirzepatida' }, linkMatches: [{ name: 'Mounjaro', activeIngredient: 'Tirzepatida' }], dismissLink }))
    fireEvent.press(r.getByTestId('setup-link-dismiss'))
    expect(dismissLink).toHaveBeenCalled()
    expect(r.queryByTestId('setup-card-molecula')).toBeNull()
  })

  it('pergunta o princípio com candidato tirzepatida/semaglutida (qualquer cadência) ou cadência ≥ 7 dias', () => {
    const daily = { ...p, frequency: 'diário', weekdays: [] }
    const byCandidate = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, protocol: daily, medicine: lipoless, linkMatches: [{ name: 'Mounjaro', activeIngredient: 'Tirzepatida' }] }))
    fireEvent.press(byCandidate.getByTestId('setup-link-dismiss'))
    expect(byCandidate.getByTestId('setup-card-molecula')).toBeTruthy()

    const every10 = { ...p, frequency: 'intervalo_dias', interval_days: 10, weekdays: [] }
    const byCadence = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, protocol: every10, medicine: lipoless, linkMatches: [{ name: 'Lipless', activeIngredient: 'Bezafibrato' }] }))
    fireEvent.press(byCadence.getByTestId('setup-link-dismiss'))
    expect(byCadence.getByTestId('setup-card-molecula')).toBeTruthy()
  })

  it('remédio com código ou não injetável: "Não é" dispensa direto, sem pergunta', () => {
    const dismissLink = jest.fn(() => Promise.resolve())
    const r = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, medicine: { ...lipoless, presentation: 'comprimido' }, linkMatches: [{ name: 'X' }], dismissLink }))
    fireEvent.press(r.getByTestId('setup-link-dismiss'))
    expect(dismissLink).toHaveBeenCalled()

    const dismissCoded = jest.fn(() => Promise.resolve())
    const coded = renderSlot(setup({ card: { kind: 'vincular', medicineId: 'm9', protocolId: 'p1' }, medicine: { ...lipoless, therapeutic_class_code: 'A10S' }, linkMatches: [{ name: 'X', activeIngredient: 'Tirzepatida' }], dismissLink: dismissCoded }))
    fireEvent.press(coded.getByTestId('setup-link-dismiss'))
    expect(dismissCoded).toHaveBeenCalled()
    expect(coded.queryByTestId('setup-card-molecula')).toBeNull()
  })
})
