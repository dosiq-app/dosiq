/**
 * treatmentMeasureSeries — medida × etapa do tratamento (contrato da 069 FR-010/FR-012, criado pela
 * 097 DS-7 e consumido pelo relatório clínico e pelo card da 069-B).
 *
 * Puro: o chamador traz as medidas, as etapas (sem titulação ⇒ 1 etapa) e as contagens diárias de
 * dose. Sem copy, sem cor, sem juízo: nada de diferença calculada nem média desenhada (ADR-062).
 *
 * - Agregação por DIA LOCAL do dono; várias medidas no mesmo dia ⇒ vale a mais recente.
 * - Adesão por etapa = taken / (taken + missed) do período da etapa (ADR-054, mesmo denominador
 *   binário de `computeAdherenceFromInstances`); pausado/pulado/pendente fora.
 * - Etapa iniciada antes da janela é cortada no início (`clipped`).
 */
import { localDayOf } from './report/reportFormat'
import {
  contextGroups,
  measureStat,
  secondaryStat,
  type MeasureContextGroup,
  type MeasureStat,
} from './report/reportSections/measures'
import { formatBiomarkerContext } from '../utils/biomarkerDisplay'
import type { DoseParts } from '../utils/doseUnit'

export interface MeasureInput {
  type: string
  value: number
  measured_at: string
  /** Diastólica (pressão arterial); ausente/`null` nos demais tipos. */
  value_secondary?: number | null
  /** Momento cru (`jejum`, `em_repouso`…); ausente/`null` = sem momento. */
  context?: string | null
}

export interface MeasureStepInput {
  doseLabel: string
  /** Forma curta estruturada da dose (rótulo da faixa do gráfico); ausente = cortar o rótulo (legado). */
  doseShort?: DoseParts | null
  /** Posição real na escada (1-based). Ausente = conta só as etapas da janela (legado). */
  position?: number
  /** Dia local de início; `null` = sem data (etapa não iniciada — ignorada). */
  start: string | null
  /** Dia local de fim (exclusivo: o dia em que a próxima começa); `null` = em aberto. */
  end: string | null
  current: boolean
}

export interface DoseDayCount {
  day: string
  taken: number
  missed: number
}

export interface MeasureSeriesStep {
  index: number
  dose: string
  /** Forma curta estruturada da dose; ausente/null = rótulo cortado (fallback). */
  doseShort?: DoseParts | null
  start: string
  end: string | null
  /** A etapa começou antes da janela e foi cortada. */
  clipped: boolean
  meanKg: number | null
  count: number
  taken: number
  expected: number
  current: boolean
}

export interface TreatmentMeasureSeries {
  points: { day: string; kg: number }[]
  steps: MeasureSeriesStep[]
  firstDay: string | null
  lastDay: string | null
}

/**
 * Estado do gráfico de peso (ADR-125 §3, revoga o limiar 3×14d da 069 B-0..B-3):
 * `empty` = 0 dias com pesagem · `single` = 1 (só o número) · `chart` = ≥ 2 (linha).
 */
export type MeasureSeriesState = 'chart' | 'single' | 'empty'

export interface BuildTreatmentMeasureSeriesArgs {
  biomarkerType: string
  measures: MeasureInput[]
  steps: MeasureStepInput[]
  doseDays: DoseDayCount[]
  timezone: string
  /** Janela local inclusiva (relatório: o período; 069: início da 1ª etapa até hoje). */
  from: string
  to: string
}

function _inStep(day: string, start: string, end: string | null): boolean {
  return day >= start && (end === null || day < end)
}

/** Um ponto por dia local na janela: a medida mais recente do dia. */
function _dailyPoints(measures: MeasureInput[], type: string, tz: string, from: string, to: string) {
  const latest = new Map<string, { at: string; value: number }>()
  for (const m of measures) {
    const value = Number(m.value)
    const day = m.type === type && Number.isFinite(value) ? localDayOf(m.measured_at, tz) : null
    if (!day || day < from || day > to) continue
    const prev = latest.get(day)
    if (!prev || m.measured_at > prev.at) latest.set(day, { at: m.measured_at, value })
  }
  return [...latest.entries()]
    .map(([day, v]) => ({ day, kg: v.value }))
    .sort((a, b) => (a.day < b.day ? -1 : 1))
}

/** Etapa recortada à janela, ou `null` se não cruza a janela. */
function _clipStep(s: MeasureStepInput, from: string, to: string): { start: string; end: string | null } | null {
  if (!s.start || s.start > to || (s.end !== null && s.end <= from)) return null
  return { start: s.start < from ? from : s.start, end: s.end !== null && s.end > to ? null : s.end }
}

function _doseCounts(doseDays: DoseDayCount[], start: string, end: string | null, from: string, to: string) {
  let taken = 0
  let missed = 0
  for (const d of doseDays) {
    if (d.day < from || d.day > to || !_inStep(d.day, start, end)) continue
    taken += d.taken
    missed += d.missed
  }
  return { taken, expected: taken + missed }
}

function _mean(values: number[]): number | null {
  if (values.length === 0) return null
  return Math.round((values.reduce((a, v) => a + v, 0) / values.length) * 10) / 10
}

export function buildTreatmentMeasureSeries({
  biomarkerType,
  measures,
  steps,
  doseDays,
  timezone,
  from,
  to,
}: BuildTreatmentMeasureSeriesArgs): TreatmentMeasureSeries {
  const points = _dailyPoints(measures, biomarkerType, timezone, from, to)
  const seriesSteps: MeasureSeriesStep[] = []
  for (const s of steps) {
    const clip = _clipStep(s, from, to)
    if (!clip) continue
    const inStep = points.filter((p) => _inStep(p.day, clip.start, clip.end)).map((p) => p.kg)
    seriesSteps.push({
      // Numera pela escada, não pela janela: etapa 3 cortada pela janela continua "Etapa 3".
      index: s.position ?? seriesSteps.length + 1,
      dose: s.doseLabel,
      ...(s.doseShort ? { doseShort: s.doseShort } : {}),
      start: clip.start,
      end: clip.end,
      clipped: (s.start as string) < from,
      meanKg: _mean(inStep),
      count: inStep.length,
      ..._doseCounts(doseDays, clip.start, clip.end, from, to),
      current: s.current,
    })
  }

  return {
    points,
    steps: seriesSteps,
    firstDay: points[0]?.day ?? null,
    lastDay: points[points.length - 1]?.day ?? null,
  }
}

/** Estado do gráfico (ADR-125): conta os pontos — peso 1 por dia; glicemia/pressão, cada leitura. */
export function pickMeasureSeriesState(series: { points: readonly unknown[] }): MeasureSeriesState {
  const n = series.points.length
  if (n >= 2) return 'chart'
  return n === 1 ? 'single' : 'empty'
}

/** Uma leitura do tipo da série, no dia local do dono. */
export interface MeasureReading {
  day: string
  at: string
  value: number
  /** Diastólica (pressão); `null` quando não registrada ou em outro tipo. */
  secondary: number | null
  context: string | null
  /** Rótulo PT do momento; `null` se vazio/desconhecido. */
  contextLabel: string | null
}

/** Estatística de uma etapa: o core calcula tudo, quem desenha escolhe o que mostrar. */
export interface StepMeasureStats {
  /** Mesmo índice de `MeasureSeriesStep.index`. */
  index: number
  /** Valor principal (peso, glicemia, sistólica); `null` = etapa sem leitura. */
  stat: MeasureStat | null
  mean: number | null
  /** Diastólica, com n próprio (pressão com um componente só não infla o outro). */
  secondary: MeasureStat | null
  byContext: MeasureContextGroup[]
}

export interface StepReadings {
  /** Em ordem cronológica. Peso: 1 por dia (a mais recente); glicemia/pressão: todas. */
  points: MeasureReading[]
  /** Alinhado por posição com `TreatmentMeasureSeries.steps`. */
  steps: StepMeasureStats[]
}

export interface BuildStepReadingsArgs {
  biomarkerType: string
  measures: MeasureInput[]
  steps: MeasureSeriesStep[]
  timezone: string
  from: string
  to: string
}

function _readings(measures: MeasureInput[], type: string, tz: string, from: string, to: string): MeasureReading[] {
  const out: MeasureReading[] = []
  for (const m of measures) {
    const value = Number(m.value)
    if (m.type !== type || !Number.isFinite(value)) continue
    const day = localDayOf(m.measured_at, tz)
    if (!day || day < from || day > to) continue
    const sec = m.value_secondary == null ? Number.NaN : Number(m.value_secondary)
    const context = m.context ?? null
    out.push({
      day,
      at: m.measured_at,
      value,
      secondary: Number.isFinite(sec) ? sec : null,
      context,
      contextLabel: formatBiomarkerContext(context),
    })
  }
  // Instante absoluto, não a string: offsets diferentes (-03 × Z) invertem a ordem lexical.
  out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  if (type !== 'peso') return out
  // Peso segue a régua da série: um ponto por dia, o mais recente (out está em ordem cronológica).
  const byDay = new Map<string, MeasureReading>()
  for (const r of out) byDay.set(r.day, r)
  return [...byDay.values()]
}

/**
 * Leituras da medida escolhida e estatística por etapa. Fonte única do
 * bloco por etapa no PDF e no card: sem faixa-alvo, cor ou juízo (ADR-062).
 */
export function buildStepReadings({ biomarkerType, measures, steps, timezone, from, to }: BuildStepReadingsArgs): StepReadings {
  const points = _readings(measures, biomarkerType, timezone, from, to)
  return {
    points,
    steps: steps.map((s) => {
      const inStep = points.filter((p) => _inStep(p.day, s.start, s.end))
      const values = inStep.map((p) => p.value)
      return {
        index: s.index,
        stat: measureStat(values),
        mean: _mean(values),
        secondary: secondaryStat(inStep),
        byContext: inStep.length ? contextGroups(inStep) : [],
      }
    }),
  }
}
