// buildStepReadings — leituras e estatística por etapa da medida escolhida (spec 122 FR-001/FR-003).
// Instantes com offset -03 explícito e dias locais literais (AP-270).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildStepReadings, type MeasureInput, type MeasureSeriesStep } from '../treatmentMeasureSeries'

const TZ = 'America/Sao_Paulo'
const at = (day: string, time = '08:00') => `${day}T${time}:00-03:00`

const step = (index: number, start: string, end: string | null): MeasureSeriesStep => ({
  index,
  dose: `${index} mg`,
  start,
  end,
  clipped: false,
  meanKg: null,
  count: 0,
  taken: 0,
  expected: 0,
  current: end === null,
})

// Etapa 1: 01–10/03 · intervalo 10–12/03 (fora de etapa) · Etapa 2: 12/03 em diante.
const STEPS = [step(1, '2026-03-01', '2026-03-10'), step(2, '2026-03-12', null)]

function build(type: string, measures: MeasureInput[], steps = STEPS) {
  return buildStepReadings({ biomarkerType: type, measures, steps, timezone: TZ, from: '2026-03-01', to: '2026-03-31' })
}

const pa = (day: string, sys: number, dia: number | null, time = '08:00'): MeasureInput => ({
  type: 'pressao_arterial',
  value: sys,
  value_secondary: dia,
  context: null,
  measured_at: at(day, time),
})
const gly = (day: string, v: number, context: string | null, time = '08:00'): MeasureInput => ({
  type: 'glicemia',
  value: v,
  value_secondary: null,
  context,
  measured_at: at(day, time),
})

describe('buildStepReadings — spec 122', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('PA: todas as leituras (várias no dia), stat por componente e por etapa', () => {
    const r = build('pressao_arterial', [
      pa('2026-03-02', 150, 95, '07:00'),
      pa('2026-03-02', 140, 90, '21:00'),
      pa('2026-03-05', 146, 92),
      pa('2026-03-15', 132, 84),
      pa('2026-03-20', 128, 80),
    ])
    expect(r.points).toHaveLength(5)
    expect(r.steps[0]).toMatchObject({
      index: 1,
      stat: { n: 3, min: 140, median: 146, max: 150 },
      secondary: { n: 3, min: 90, median: 92, max: 95 },
    })
    expect(r.steps[1]).toMatchObject({ index: 2, stat: { n: 2, median: 130 }, secondary: { n: 2, median: 82 } })
  })

  it('PA com só a sistólica: n reportado por componente', () => {
    const r = build('pressao_arterial', [pa('2026-03-02', 150, null), pa('2026-03-03', 140, 90)])
    expect(r.steps[0].stat?.n).toBe(2)
    expect(r.steps[0].secondary).toEqual({ n: 1, min: 90, median: 90, max: 90 })
  })

  it('glicemia: quebra por momento; desconhecido/vazio vira "sem momento"', () => {
    const r = build('glicemia', [
      gly('2026-03-02', 98, 'jejum', '07:00'),
      gly('2026-03-02', 160, 'pos_refeicao', '13:00'),
      gly('2026-03-03', 102, 'jejum'),
      gly('2026-03-04', 120, null),
      gly('2026-03-05', 130, 'inventado'),
    ])
    const groups = r.steps[0].byContext.map((g) => [g.label, g.stat.n])
    expect(groups).toEqual([
      ['Depois de comer', 1],
      ['Jejum', 2],
      ['sem momento', 2],
    ])
    expect(r.steps[0].stat?.n).toBe(5)
  })

  it('etapa sem leitura: stat null (nunca zero)', () => {
    const r = build('glicemia', [gly('2026-03-02', 98, 'jejum')])
    expect(r.steps[1]).toMatchObject({ index: 2, stat: null, mean: null, secondary: null, byContext: [] })
  })

  it('leitura no intervalo entre etapas: no gráfico, fora das etapas', () => {
    const r = build('glicemia', [gly('2026-03-11', 99, 'jejum'), gly('2026-03-02', 98, 'jejum')])
    expect(r.points.map((p) => p.day)).toEqual(['2026-03-02', '2026-03-11'])
    expect(r.steps.map((s) => s.stat?.n ?? 0)).toEqual([1, 0])
  })

  it('peso: 1 ponto por dia (o mais recente) e média igual à da série', () => {
    const peso = (day: string, v: number, time: string): MeasureInput => ({ type: 'peso', value: v, measured_at: at(day, time) })
    const r = build('peso', [peso('2026-03-02', 90, '07:00'), peso('2026-03-02', 89, '21:00'), peso('2026-03-04', 88, '07:00')])
    expect(r.points.map((p) => [p.day, p.value])).toEqual([
      ['2026-03-02', 89],
      ['2026-03-04', 88],
    ])
    expect(r.steps[0]).toMatchObject({ mean: 88.5, stat: { n: 2, min: 88, median: 88.5, max: 89 } })
  })

  it('ordena pelo instante, não pela string (offsets diferentes)', () => {
    const r = build('glicemia', [
      { ...gly('2026-03-02', 120, 'jejum'), measured_at: '2026-03-02T11:30:00Z' }, // 08:30 local
      gly('2026-03-02', 98, 'jejum', '09:00'), // 12:00Z, lexicalmente menor que o anterior
    ])
    expect(r.points.map((p) => p.value)).toEqual([120, 98])
  })

  it('ignora outro tipo, valor não finito, fora da janela e sem medidas', () => {
    const r = build('glicemia', [
      pa('2026-03-02', 140, 90),
      { ...gly('2026-03-02', 0, 'jejum'), value: Number.NaN },
      gly('2026-02-20', 100, 'jejum'),
    ])
    expect(r.points).toEqual([])
    expect(r.steps.every((s) => s.stat === null)).toBe(true)
    expect(build('glicemia', []).points).toEqual([])
  })
})
