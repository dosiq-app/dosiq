// Medida por etapa segue a medida escolhida do tratamento (spec 122 slice A: PO-3, PO-4, PO-6, PO-8).
// Instantes com offset -03 explícito; dias locais literais (AP-270).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildReportModel } from '../reportModel'
import { reportSectionsOf } from '../reportAnalytics'
import type { ReportBiomarkerRow, ReportInputs } from '../reportTypes'
import { dd, GEN } from './reportFixture'
import { bio, READINGS, scenario } from './measureLadderFixture'

const ladderOf = (inputs: ReportInputs) => buildReportModel(inputs, { generatedAt: GEN }).ladders.find((l) => l.protocolId === 'p_moun')

describe('buildReportModel — medida por etapa (spec 122)', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('PA escolhida: série tipada com sist/diast por etapa; sem série de peso (PO-1 modelo)', () => {
    const l = ladderOf(scenario('pressao_arterial'))
    expect(l?.measureSeries?.type).toBe('pressao_arterial')
    expect(l?.measureSeries?.chart).toBe(true)
    expect(l?.measureSeries?.readings.steps.map((s) => [s.index, s.stat?.median, s.secondary?.median])).toEqual([
      [1, 148, 93.5],
      [2, 130, 82],
    ])
    expect(l?.weightSeries).toBeNull()
    expect(l?.weightChart).toBe(false)
  })

  it('glicemia escolhida: série de glicemia com quebra por momento', () => {
    const l = ladderOf(scenario('glicemia'))
    expect(l?.measureSeries?.type).toBe('glicemia')
    expect(l?.measureSeries?.readings.steps.map((s) => s.byContext.map((g) => g.label))).toEqual([['Jejum'], ['Depois de comer']])
    expect(l?.weightSeries).toBeNull()
  })

  it("'nenhum' não gera série nenhuma (PO-3)", () => {
    const l = ladderOf(scenario('nenhum'))
    expect(l?.measureSeries).toBeNull()
    expect(l?.weightSeries).toBeNull()
    expect(l?.outsideSteps).toBeNull()
  })

  it('valor fora do enum não cai no legado do peso', () => {
    expect(ladderOf(scenario('altura'))?.measureSeries).toBeNull()
  })

  it('legado NULL (semanal/injetável) segue em peso; weightSeries é a mesma série (PO-4)', () => {
    for (const tracked of [null, undefined]) {
      const l = ladderOf(scenario(tracked))
      expect(l?.measureSeries?.type).toBe('peso')
      expect(l?.weightSeries).toBe(l?.measureSeries?.series)
      expect(l?.weightChart).toBe(true)
    }
  })

  it('legado NULL em diário oral: nada (PO-4)', () => {
    const inputs = scenario(null)
    inputs.protocols = inputs.protocols.map((p) => (p.id === 'p_moun' ? { ...p, frequency: 'diário' } : p))
    inputs.medicines = inputs.medicines.map((m) => (m.id === 'm_moun' ? { ...m, presentation: 'comprimido' } : m))
    expect(ladderOf(inputs)?.measureSeries).toBeNull()
  })

  it('escolha viva: trocar peso → PA muda o tipo em todas as etapas, inclusive passadas (PO-6)', () => {
    const before = ladderOf(scenario('peso'))
    const after = ladderOf(scenario('pressao_arterial'))
    expect(before?.measureSeries?.type).toBe('peso')
    expect(after?.measureSeries?.type).toBe('pressao_arterial')
    expect(after?.measureSeries?.readings.steps.every((s) => (s.stat?.n ?? 0) > 0)).toBe(true)
  })

  it('PA escolhida sem nenhuma leitura de PA: sem bloco', () => {
    const l = ladderOf(scenario('pressao_arterial', { biomarkers: READINGS.filter((b) => b.type !== 'pressao_arterial') }))
    expect(l?.measureSeries).toBeNull()
  })

  it('1 leitura só: tabela sem gráfico (limiar da 121: ≥2)', () => {
    const l = ladderOf(scenario('glicemia', { biomarkers: [READINGS[4]] }))
    expect(l?.measureSeries?.chart).toBe(false)
  })

  it('2 leituras no MESMO dia contam como 2 para o gráfico de PA', () => {
    const sameDay = [
      bio('pressao_arterial', '2026-09-02T07:00:00-03:00', 150, 95),
      bio('pressao_arterial', '2026-09-02T21:00:00-03:00', 140, 90),
    ]
    expect(ladderOf(scenario('pressao_arterial', { biomarkers: sameDay }))?.measureSeries?.chart).toBe(true)
  })

  it('fora das etapas passa a existir também em escada de PA (E-7)', () => {
    const inputs = scenario('pressao_arterial')
    // Intervalo entre etapas: a 2ª começa em 17/09; a dose do dia 16 não cai em etapa nenhuma.
    inputs.titrationSteps = inputs.titrationSteps.map((s) => (s.id === 's2' ? { ...s, started_at: '2026-09-17T09:00:00-03:00' } : s))
    inputs.doseDays = [...inputs.doseDays, dd('p_moun', 'm_moun', '2026-09-16', '09:00', { taken_count: 1 })]
    expect(ladderOf(inputs)?.outsideSteps).toEqual({ taken: 1, expected: 1 })
  })

  it('leitura completa: >1000 leituras de PA entram todas (PO-8)', () => {
    const many: ReportBiomarkerRow[] = []
    for (let i = 0; i < 1200; i++) {
      const day = String(1 + (i % 29)).padStart(2, '0')
      const min = String(i % 60).padStart(2, '0')
      const hour = String(6 + Math.floor(i / 60) % 12).padStart(2, '0')
      many.push(bio('pressao_arterial', `2026-09-${day}T${hour}:${min}:00-03:00`, 120 + (i % 20), 80))
    }
    const l = ladderOf(scenario('pressao_arterial', { biomarkers: many }))
    expect(l?.measureSeries?.readings.points).toHaveLength(1200)
    expect(l?.measureSeries?.readings.steps.reduce((n, s) => n + (s.stat?.n ?? 0), 0)).toBe(1200)
  })

  it('analytics: weight_series só para peso; measure_series_<tipo> para glicemia/PA', () => {
    const sections = (t: string) => reportSectionsOf(buildReportModel(scenario(t), { generatedAt: GEN })).split(',')
    expect(sections('peso')).toContain('weight_series')
    expect(sections('peso').some((s) => s.startsWith('measure_series_'))).toBe(false)
    expect(sections('pressao_arterial')).toContain('measure_series_pressao_arterial')
    expect(sections('pressao_arterial')).not.toContain('weight_series')
    expect(sections('glicemia')).toContain('measure_series_glicemia')
  })
})
