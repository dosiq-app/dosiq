// Bloco "medida por etapa" no PDF (spec 122 slice A: PO-1, PO-2, PO-3, PO-5; DS-1..DS-5, ADR-127).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildReportModel } from '../reportModel'
import { renderReportHtml } from '../reportTemplate'
import type { ReportInputs } from '../reportTypes'
import { GEN } from './reportFixture'
import { bio, READINGS, scenario } from './measureLadderFixture'

const render = (inputs: ReportInputs) => renderReportHtml(buildReportModel(inputs, { generatedAt: GEN }))

/** Trecho da seção de escadas (até a próxima seção). */
function laddersOf(html: string): string {
  const start = html.indexOf('Escadas de titulação')
  if (start < 0) return ''
  const next = html.indexOf('<h2>', start)
  return html.slice(start, next < 0 ? undefined : next)
}

/** Trecho da §3.7 Medidas. */
function measuresOf(html: string): string {
  const start = html.indexOf('<h2>Medidas</h2>')
  if (start < 0) return ''
  const next = html.indexOf('<h2>', start + 5)
  return html.slice(start, next < 0 ? undefined : next)
}

describe('PDF — medida por etapa (spec 122)', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('PA: título, tabela etapa × componente com n/mín/mediana/máx e gráfico com traço de mediana; sem peso (PO-1)', () => {
    const ladders = laddersOf(render(scenario('pressao_arterial')))
    expect(ladders).toContain('Pressão arterial durante o tratamento')
    expect(ladders).not.toContain('Peso durante o tratamento')
    expect(ladders).toContain('<th>Componente <span style="text-transform:none">(mmHg)</span></th>')
    expect(ladders).toMatch(/Sistólica<\/td><td class="num">2<\/td><td class="num">146<\/td><td class="num">148<\/td><td class="num">150<\/td>/)
    expect(ladders).toMatch(/Diastólica<\/td><td class="num">2<\/td><td class="num">92<\/td><td class="num">93,5<\/td><td class="num">95<\/td>/)
    expect(ladders).toContain('aria-label="Pressão arterial durante o tratamento"')
    // ADR-127: um traço de mediana por componente por etapa, cinza tracejado, sem rótulo de valor.
    const medians = ladders.match(/class="median"[^>]*>/g) ?? []
    expect(medians).toHaveLength(4)
    for (const m of medians) expect(m).toMatch(/stroke="#9ca3af".*stroke-dasharray/)
    // Traços de etapas vizinhas não se encostam: fim de um < início do seguinte.
    const xs = medians.map((m) => [Number(/x1="([\d.]+)"/.exec(m)?.[1]), Number(/x2="([\d.]+)"/.exec(m)?.[1])])
    expect(xs[1][1]).toBeLessThan(xs[2][0])
    // Eixo sem unidade (a unidade fica no cabeçalho da tabela): não encavala com o rótulo da faixa.
    expect(ladders).not.toMatch(/<text x="0"[^>]*>[^<]*mmHg/)
    // Sistólica = ponto cheio, diastólica = vazado (legenda em P&B).
    expect(ladders).toContain('<div class="legend" style="justify-content:center;padding-bottom:20px">')
    expect(ladders).toContain('sistólica')
    expect(ladders).toContain('diastólica')
  })

  it('glicemia: tabela etapa × momento, marcadores por momento e sem traço de mediana (PO-2)', () => {
    const ladders = laddersOf(render(scenario('glicemia')))
    expect(ladders).toContain('Glicemia durante o tratamento')
    expect(ladders).toContain('<th>Momento <span style="text-transform:none">(mg/dL)</span></th>')
    expect(ladders).toMatch(/Jejum<\/td><td class="num">1<\/td>/)
    expect(ladders).toMatch(/Depois de comer<\/td><td class="num">1<\/td>/)
    expect(ladders).toContain('aria-label="Glicemia durante o tratamento"')
    expect(ladders).not.toContain('class="median"')
    expect(ladders).toContain('depois de comer') // legenda da §3.7 reusada
  })

  it("'nenhum': nenhum bloco por etapa (PO-3)", () => {
    const ladders = laddersOf(render(scenario('nenhum')))
    expect(ladders).toContain('Etapa 1')
    expect(ladders).not.toContain('durante o tratamento')
  })

  it('etapa sem leitura: "sem medição", nunca zero; doses tomadas na mesma linha', () => {
    const ladders = laddersOf(render(scenario('glicemia', { biomarkers: [READINGS[4]] })))
    expect(ladders).toMatch(/Etapa 2<\/td><td colspan="5" class="mute">sem medição<\/td><td class="num">1 de 1<\/td>/)
    // 1 leitura só: tabela, sem gráfico (limiar ≥ 2).
    expect(ladders).not.toContain('aria-label="Glicemia durante o tratamento"')
  })

  it('fora das etapas: linha final da tabela fecha com a §3.4', () => {
    const inputs = scenario('pressao_arterial')
    inputs.titrationSteps = inputs.titrationSteps.map((s) => (s.id === 's2' ? { ...s, started_at: '2026-09-17T09:00:00-03:00' } : s))
    inputs.doseDays = [...inputs.doseDays, { ...inputs.doseDays[inputs.doseDays.length - 1], day: '2026-09-16' }]
    expect(laddersOf(render(inputs))).toContain('Fora das etapas registradas</td><td colspan="5"></td><td class="num">1 de 1</td>')
  })

  it('legado NULL: peso inalterado (linhas por etapa, sem tabela nova)', () => {
    const ladders = laddersOf(render(scenario(null)))
    expect(ladders).toContain('Peso durante o tratamento')
    expect(ladders).toContain('Peso médio')
    expect(ladders).not.toContain('<th>Componente')
  })
})

describe('§3.7 sem gráfico duplicado (spec 122 PO-5)', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  const glyMany = [
    bio('glicemia', '2026-09-02T07:00:00-03:00', 98, null, 'jejum'),
    bio('glicemia', '2026-09-10T07:00:00-03:00', 104, null, 'jejum'),
    bio('glicemia', '2026-09-21T13:00:00-03:00', 160, null, 'pos_refeicao'),
  ]

  it('com escada de glicemia com gráfico: §3.7 mantém a tabela e omite o gráfico', () => {
    const measures = measuresOf(render(scenario('glicemia', { biomarkers: glyMany })))
    expect(measures).toContain('<th>Momento (mg/dL)</th>')
    expect(measures).not.toContain('aria-label="Glicemia no período"')
    expect(measures).toContain('Glicemia por etapa: ver "Escadas de titulação".')
  })

  it('sem escada de glicemia: §3.7 da glicemia como hoje (com gráfico)', () => {
    const measures = measuresOf(render(scenario('pressao_arterial', { biomarkers: [...glyMany, ...READINGS.slice(0, 4)] })))
    expect(measures).toContain('aria-label="Glicemia no período"')
    expect(measures).not.toContain('Glicemia por etapa')
  })

  it('com escada de PA: §3.7 mantém a tabela de PA (sem gráfico de PA, que nunca existiu)', () => {
    const measures = measuresOf(render(scenario('pressao_arterial')))
    expect(measures).toContain('Pressão arterial')
    expect(measures).toContain('Sistólica × diastólica')
    expect(measures).toContain('Pressão arterial por etapa: ver "Escadas de titulação".')
  })

  it('sem escada de PA: §3.7 da PA sem nota', () => {
    const measures = measuresOf(render(scenario('glicemia', { biomarkers: [...glyMany, ...READINGS.slice(0, 4)] })))
    expect(measures).toContain('Sistólica × diastólica')
    expect(measures).not.toContain('Pressão arterial por etapa')
  })
})
