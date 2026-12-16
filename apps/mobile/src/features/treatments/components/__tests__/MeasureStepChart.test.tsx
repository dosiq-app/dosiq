import { describe, it, expect, afterEach } from '@jest/globals'
import React from 'react'
import { render, fireEvent } from '@testing-library/react-native'
import MeasureStepChart from '../MeasureStepChart'
import { GLY_READINGS, PA_READINGS, seriesOf } from '../__fixtures__/stepMeasureFixture'

function renderAt(measure: 'glicemia' | 'pressao_arterial', width = 300) {
  const readings = measure === 'glicemia' ? GLY_READINGS : PA_READINGS
  const view = render(<MeasureStepChart measure={measure} series={seriesOf() as never} readings={readings as never} today="2026-11-15" />)
  if (width) fireEvent(view.getByTestId('measure-plot'), 'layout', { nativeEvent: { layout: { width, height: 180 } } })
  return view
}

describe('MeasureStepChart', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('pressão: sistólica cheia por leitura, diastólica só quando registrada', () => {
    const v = renderAt('pressao_arterial')
    expect(v.getAllByTestId('measure-point')).toHaveLength(3)
    expect(v.getAllByTestId('measure-point-secondary')).toHaveLength(2)
  })

  it('pressão: um traço de mediana por componente com leitura; etapa sem leitura não tem traço', () => {
    const v = renderAt('pressao_arterial')
    // etapa 1: sist + diast; etapa 2: só sist; etapa 3: nada
    expect(v.getAllByTestId('measure-median')).toHaveLength(3)
  })

  it('glicemia: sem traço de mediana; legenda com as 4 formas do PDF', () => {
    const v = renderAt('glicemia')
    expect(v.queryAllByTestId('measure-median')).toHaveLength(0)
    expect(v.getAllByTestId('measure-point')).toHaveLength(3)
    for (const l of ['jejum ou antes de comer', 'depois de comer', 'ao deitar', 'outro ou sem momento']) {
      expect(v.getByText(l)).toBeTruthy()
    }
  })

  it('uma faixa por etapa', () => {
    expect(renderAt('glicemia').getAllByTestId('measure-step-band')).toHaveLength(3)
  })

  it('antes do layout (largura 0): sem pontos, sem faixas', () => {
    const v = renderAt('pressao_arterial', 0)
    expect(v.queryAllByTestId('measure-point')).toHaveLength(0)
    expect(v.queryAllByTestId('measure-step-band')).toHaveLength(0)
  })

  it('rótulo de acessibilidade por tipo', () => {
    const v = renderAt('pressao_arterial')
    expect(v.getByTestId('measure-step-chart').props.accessibilityLabel).toMatch(/^Gráfico de pressão arterial por etapa: 3 medições de .* 3 etapas\.$/)
  })
})
