// TreatmentStepMeasureCard — glicemia/pressão por etapa: estados, fallback semanal, linhas e a11y por etapa.
import { describe, it, expect, afterEach } from '@jest/globals'
import React from 'react'
import { render, fireEvent } from '@testing-library/react-native'
import { GLY_READINGS, PA_READINGS, seriesOf } from '../__fixtures__/stepMeasureFixture'

let mockHook: any = {}
const mockHookArgs = jest.fn()
jest.mock('../../hooks/useTreatmentMeasureSeries', () => ({
  useTreatmentMeasureSeries: (...a) => {
    mockHookArgs(...a)
    return mockHook
  },
}))
jest.mock('lucide-react-native', () => ({ Ruler: 'Ruler', AlertCircle: 'AlertCircle', ChevronRight: 'ChevronRight', ChevronDown: 'ChevronDown', ChevronUp: 'ChevronUp' }))
jest.mock('../TreatmentMeasureCard', () => {
  const { Text: T } = jest.requireActual('react-native')
  const Weekly = ({ measure }) => <T testID="weekly-card">{measure}</T>
  return { __esModule: true, default: Weekly }
})
let mockSheetProps: any = null
jest.mock('@measures/components/MeasureLogSheet', () => (props) => {
  mockSheetProps = props
  return null
})
const mockCreate = jest.fn()
jest.mock('@measures/services/measuresRepo', () => ({ measuresRepo: { create: (...a) => mockCreate(...a) } }))
const mockNavigate = jest.fn()
jest.mock('@navigation/navigateCrossTab', () => ({ navigateCrossTab: (...a) => mockNavigate(...a) }))
jest.mock('@platform/analytics/productAnalytics', () => ({ logEvent: jest.fn() }))
jest.mock('@platform/supabase/nativeSupabaseClient', () => ({ supabase: {} }))

import TreatmentStepMeasureCard from '../TreatmentStepMeasureCard'

const PROTO = { id: 'p1', tracked_measure: 'pressao_arterial' }
const base = { loading: false, error: null, refreshAfterSave: jest.fn(), retry: jest.fn() }
const dataOf = (readings, state = 'chart', hasLadder = true) => ({
  series: seriesOf(),
  readings,
  state,
  hasLadder,
  today: '2026-11-15',
  timezone: 'America/Sao_Paulo',
})

const renderCard = (measure: 'glicemia' | 'pressao_arterial') =>
  render(<TreatmentStepMeasureCard protocol={PROTO as never} measure={measure} />)

const renderOpen = (measure: 'glicemia' | 'pressao_arterial') => {
  const v = renderCard(measure)
  fireEvent.press(v.getByTestId('step-measure-toggle'))
  return v
}

describe('TreatmentStepMeasureCard', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
    mockSheetProps = null
  })

  it('pede ao hook o tipo escolhido', () => {
    mockHook = { ...base, data: dataOf(PA_READINGS) }
    renderCard('pressao_arterial')
    expect(mockHookArgs).toHaveBeenCalledWith(PROTO, 'pressao_arterial')
  })

  it('pressão com escada: título por tipo, gráfico, uma linha por etapa com mediana e "Sem medição"', () => {
    mockHook = { ...base, data: dataOf(PA_READINGS) }
    const v = renderOpen('pressao_arterial')
    expect(v.getByText('PRESSÃO DURANTE O TRATAMENTO')).toBeTruthy()
    expect(v.getByTestId('measure-step-chart')).toBeTruthy()
    expect(v.getAllByTestId('step-measure-row')).toHaveLength(3)
    expect(v.getByText('Mediana 138 por 89 mmHg · 2 medições')).toBeTruthy()
    expect(v.getByText('Mediana sistólica 130 mmHg · 1 medição')).toBeTruthy()
    expect(v.getByText('Sem medição')).toBeTruthy()
    expect(v.getAllByText(/^Doses tomadas:/)).toHaveLength(3)
  })

  it('etapas começam recolhidas; o toque abre e anuncia o estado', () => {
    mockHook = { ...base, data: dataOf(PA_READINGS) }
    const v = renderCard('pressao_arterial')
    expect(v.queryAllByTestId('step-measure-row')).toHaveLength(0)
    expect(v.getByText('Ver por etapa (3)')).toBeTruthy()
    expect(v.getByTestId('step-measure-toggle').props.accessibilityState).toEqual({ expanded: false })
    fireEvent.press(v.getByTestId('step-measure-toggle'))
    expect(v.getAllByTestId('step-measure-row')).toHaveLength(3)
    expect(v.getByTestId('step-measure-toggle').props.accessibilityState).toEqual({ expanded: true })
  })

  it('a11y por etapa: resumo falado com mediana, n e doses', () => {
    mockHook = { ...base, data: dataOf(PA_READINGS) }
    const rows = renderOpen('pressao_arterial').getAllByTestId('step-measure-row')
    expect(rows[0].props.accessibilityLabel).toBe('Etapa 1, 2,5 mg, pressão mediana 138 por 89, 2 medições, doses tomadas 3 de 4')
    expect(rows[2].props.accessibilityLabel).toBe('Etapa 3, 7,5 mg, atual, sem medição, doses tomadas 1 de 2')
  })

  it('glicemia: uma linha por momento com leitura', () => {
    mockHook = { ...base, data: dataOf(GLY_READINGS) }
    const v = renderOpen('glicemia')
    expect(v.getByText('GLICEMIA DURANTE O TRATAMENTO')).toBeTruthy()
    expect(v.getByText('Jejum: mediana 110 mg/dL · 1 medição')).toBeTruthy()
    expect(v.getByText('Depois de comer: mediana 150 mg/dL · 1 medição')).toBeTruthy()
    expect(v.getAllByTestId('step-measure-row')[0].props.accessibilityLabel).toMatch(/glicemia: Jejum mediana 110, 1 medição; Depois de comer mediana 150/)
  })

  it('sem escada ⇒ mesmo gráfico, sem faixas e sem lista de etapas', () => {
    mockHook = { ...base, data: dataOf(PA_READINGS, 'chart', false) }
    const v = renderCard('pressao_arterial')
    expect(v.queryByTestId('weekly-card')).toBeNull()
    expect(v.getByTestId('measure-step-chart')).toBeTruthy()
    expect(v.queryAllByTestId('measure-step-band')).toHaveLength(0)
    expect(v.queryByTestId('step-measure-toggle')).toBeNull()
    expect(v.getByText('mediana do tratamento')).toBeTruthy()
  })

  it('não elegível (null, sem carregar) ⇒ card semanal', () => {
    mockHook = { ...base, data: null }
    expect(renderCard('glicemia').getByTestId('weekly-card')).toBeTruthy()
  })

  it('carregando ⇒ esqueleto, nunca o semanal', () => {
    mockHook = { ...base, loading: true, data: null }
    const v = renderCard('glicemia')
    expect(v.getByTestId('step-measure-skeleton')).toBeTruthy()
    expect(v.queryByTestId('weekly-card')).toBeNull()
  })

  it('erro ⇒ estado de erro com retry, nunca o semanal', () => {
    const retry = jest.fn()
    mockHook = { ...base, error: 'network', data: null, retry }
    const v = renderCard('pressao_arterial')
    expect(v.getByTestId('step-measure-error')).toBeTruthy()
    expect(v.queryByTestId('weekly-card')).toBeNull()
    fireEvent.press(v.getByText('Tentar de novo'))
    expect(retry).toHaveBeenCalled()
  })

  it('1 leitura: número sem gráfico, copy por tipo', () => {
    const one = { points: [PA_READINGS.points[0]], steps: PA_READINGS.steps }
    mockHook = { ...base, data: dataOf(one, 'single') }
    const v = renderCard('pressao_arterial')
    expect(v.getByTestId('step-measure-single')).toBeTruthy()
    expect(v.queryByTestId('measure-step-chart')).toBeNull()
    expect(v.getByText(/^140 por 90 mmHg · /)).toBeTruthy()
    expect(v.getByText('Só 1 medição de pressão até agora. Com mais uma, o gráfico aparece.')).toBeTruthy()
  })

  it('vazio: convite por tipo', () => {
    mockHook = { ...base, data: dataOf({ points: [], steps: GLY_READINGS.steps.map((s) => ({ ...s, stat: null, byContext: [] })) }, 'empty') }
    const v = renderCard('glicemia')
    expect(v.getByText('Nenhuma medição de glicemia registrada')).toBeTruthy()
  })

  it('com gráfico não há CTA de registro (igual ao card de peso)', () => {
    mockHook = { ...base, data: dataOf(PA_READINGS) }
    expect(renderCard('pressao_arterial').queryByText('Registrar pressão')).toBeNull()
  })

  it('registrar (vazio): sheet travada no tipo e grava pelo repo com entry_point; recarrega', async () => {
    mockHook = { ...base, data: dataOf({ points: [], steps: PA_READINGS.steps.map((s) => ({ ...s, stat: null, secondary: null, byContext: [] })) }, 'empty') }
    const v = renderCard('pressao_arterial')
    fireEvent.press(v.getByText('Registrar pressão'))
    expect(mockSheetProps.lockedType).toBe('pressao_arterial')
    await mockSheetProps.onSaved({ type: 'pressao_arterial', value: 120 })
    expect(mockCreate).toHaveBeenCalledWith({ type: 'pressao_arterial', value: 120 }, { entry_point: expect.any(String) })
    expect(base.refreshAfterSave).toHaveBeenCalled()
  })

  it('ver todas leva às medidas do tipo', () => {
    mockHook = { ...base, data: dataOf(GLY_READINGS) }
    fireEvent.press(renderCard('glicemia').getByText('Ver todas as glicemias'))
    expect(mockNavigate).toHaveBeenCalledWith(expect.anything(), expect.anything(), { type: 'glicemia' })
  })
})
