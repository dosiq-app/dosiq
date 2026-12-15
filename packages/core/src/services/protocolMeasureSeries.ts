/**
 * protocolMeasureSeries — ponte tratamento/escada → série de medida × etapa (069 Ba).
 *
 * Uma ponte só, usada pelo relatório clínico (097) e pelo card do detalhe do tratamento (069-B):
 * duplicar a conversão no mobile deixaria card e PDF divergindo em silêncio (classe R-231).
 *
 * Puro: recebe as linhas cruas da escada (`titration_steps`, mesmo shape no coletor do relatório e
 * no `getLadderForProtocol` do mobile), o tratamento, os cadastros e as contagens diárias de dose
 * (RPC `report_dose_days`). Sem copy de UI além do rótulo de dose que o relatório já usa.
 */
import { formatDosePerIntake, formatStepDose, formatStepDoseShort, localDayOf, shiftDay } from './report/reportFormat'
import type { DoseParts } from '../utils/doseUnit'
import type { ReportMedicineRow, ReportProtocolRow, ReportTitrationStepRow } from './report/reportTypes'
import { isInjectable } from '../utils/injectionSites'
import {
  buildStepReadings,
  buildTreatmentMeasureSeries,
  pickMeasureSeriesState,
  type MeasureInput,
  type MeasureSeriesState,
  type MeasureStepInput,
  type StepReadings,
  type TreatmentMeasureSeries,
} from './treatmentMeasureSeries'

/** Campos do cadastro que o rótulo de dose e a elegibilidade leem (o embed do mobile tem só estes). */
export type MeasureBridgeMedicine = Pick<
  ReportMedicineRow,
  'id' | 'presentation' | 'dosage_unit' | 'dosage_per_pill' | 'units_per_ml' | 'concentration_volume_ml'
>

export type MeasureBridgeProtocol = Pick<
  ReportProtocolRow,
  'id' | 'medicine_id' | 'frequency' | 'intake_unit' | 'dosage_per_intake' | 'start_date'
> & {
  /** Medida escolhida (spec 100). `null`/ausente = legado não decidido ⇒ predicado da 069/097. */
  tracked_measure?: string | null
}

/**
 * Elegibilidade da série para `biomarkerType`. A escolha gravada (spec 100) MANDA; o predicado da
 * 069/097 (semanal OU injetável) é só rede de contenção do legado sem escolha (`null` ou chave
 * ausente) — nunca filtro por cima da escolha (QA 2026-11-12: GLP-1 oral diário com `peso` perdia o
 * card e o bloco do PDF; escada com `glicemia` ganhava bloco de peso).
 */
export function isMeasureSeriesEligible(
  biomarkerType: string,
  protocol: Pick<MeasureBridgeProtocol, 'frequency' | 'tracked_measure'>,
  medicine: MeasureBridgeMedicine | null
): boolean {
  const chosen = protocol.tracked_measure
  if (chosen != null) return chosen === biomarkerType
  return biomarkerType === 'peso' && (isInjectable(medicine) || protocol.frequency === 'semanal')
}

export type MeasureBridgeStepRow = Pick<
  ReportTitrationStepRow,
  'position' | 'medicine_id' | 'dose' | 'intake_unit' | 'duration_days' | 'status' | 'started_at' | 'ended_at'
>

export interface MeasureBridgeDoseDay {
  protocol_id: string | null
  day: string
  taken_count: number
  missed_count: number
}

export interface LadderStepDays<M> {
  doseLabel: string
  /** Forma curta estruturada (o que a titulação muda — massa do ativo quando calculável). */
  doseShort: DoseParts | null
  /** `null` = contínua (última etapa sem fim). */
  durationDays: number | null
  /** Dia local de início (real ou previsto). */
  start: string | null
  /** Dia local de fim (real ou previsto); `null` = sem fim. */
  end: string | null
  /** Datas previstas (etapa ainda não iniciada). */
  planned: boolean
  /** Cadastro do degrau (o do tratamento quando a etapa não diz). */
  medicine: M | null
}

/**
 * Datas e rótulo de dose de cada etapa, na ordem recebida. Etapa iniciada usa `started_at`/`ended_at`
 * reais; etapa futura é PREVISTA, encadeada a partir do fim previsto da anterior (`duration_days`).
 * Cada degrau carrega o próprio medicamento (R-299: escada cross-medicamento troca de cadastro).
 */
export function ladderStepDays<M extends MeasureBridgeMedicine>(
  ordered: MeasureBridgeStepRow[],
  protocol: MeasureBridgeProtocol,
  medicines: M[],
  timezone: string
): LadderStepDays<M>[] {
  const protoMedicine = medicines.find((m) => m.id === protocol.medicine_id) ?? null
  let prevEnd: string | null = null
  return ordered.map((step) => {
    const stepMedicine = medicines.find((m) => m.id === step.medicine_id) ?? protoMedicine
    const dose = formatStepDose(step, protocol, stepMedicine) ?? '-'
    const doseShort = formatStepDoseShort(step, protocol, stepMedicine)
    const duration = Number(step.duration_days)
    const durationDays = Number.isFinite(duration) && duration > 0 ? duration : null
    const startedDay = localDayOf(step.started_at, timezone)
    const start = startedDay ?? prevEnd
    const endedDay = localDayOf(step.ended_at, timezone)
    const end = endedDay ?? (start && durationDays ? shiftDay(start, durationDays) : null)
    prevEnd = end
    return { doseLabel: dose, doseShort, durationDays, start, end, planned: startedDay === null, medicine: stepMedicine }
  })
}

export interface BuildProtocolMeasureSeriesArgs {
  biomarkerType: string
  protocol: MeasureBridgeProtocol
  medicines: MeasureBridgeMedicine[]
  /** Linhas cruas da escada do tratamento (qualquer ordem); `[]` = sem titulação. */
  steps: MeasureBridgeStepRow[]
  measures: MeasureInput[]
  doseDays: MeasureBridgeDoseDay[]
  timezone: string
  /** Dia local de referência e fim da janela (card: hoje; relatório: último dia do período). */
  to: string
  /** Piso da janela (relatório: 1º dia do período). Sem piso, a janela começa na 1ª etapa. */
  floor?: string
}

export interface ProtocolMeasureSeries {
  series: TreatmentMeasureSeries
  state: MeasureSeriesState
  /** Leituras do tipo e estatística por etapa, alinhadas com `series.steps`. */
  readings: StepReadings
}

function _seriesSteps(
  protocol: MeasureBridgeProtocol,
  medicines: MeasureBridgeMedicine[],
  steps: MeasureBridgeStepRow[],
  timezone: string,
  medicine: MeasureBridgeMedicine | null
): { seriesSteps: MeasureStepInput[]; firstStart: string | null } {
  if (steps.length >= 2) {
    const ordered = [...steps].sort((a, b) => a.position - b.position)
    const days = ladderStepDays(ordered, protocol, medicines, timezone)
    return {
      seriesSteps: days.map((d, i) => ({
        doseLabel: d.doseLabel,
        doseShort: d.doseShort,
        position: i + 1,
        start: d.planned ? null : d.start,
        end: d.end,
        current: ordered[i].status === 'current',
      })),
      firstStart: days.find((d) => !d.planned && d.start)?.start ?? null,
    }
  }
  const firstStart = protocol.start_date ?? null
  return {
    seriesSteps: [{ doseLabel: formatDosePerIntake(protocol, medicine), start: firstStart, end: null, current: true }],
    firstStart,
  }
}

/**
 * Dia local em que a série do tratamento começa (sem piso): 1ª etapa iniciada, ou `start_date`
 * sem escada. O leitor do card precisa dele ANTES de ler — mesma regra da ponte (analysis-Bb L-3).
 */
export function protocolMeasureWindowStart({
  protocol,
  medicines,
  steps,
  timezone,
}: Pick<BuildProtocolMeasureSeriesArgs, 'protocol' | 'medicines' | 'steps' | 'timezone'>): string | null {
  const medicine = medicines.find((m) => m.id === protocol.medicine_id) ?? null
  return _seriesSteps(protocol, medicines, steps, timezone, medicine).firstStart
}

/** Teto da RPC `report_dose_days` (`p_to - p_from > 186` ⇒ 22023), em dias inclusivos. */
export const DOSE_DAYS_MAX_WINDOW = 186

/**
 * Fatias contíguas e inclusivas de `[from, to]` com no máximo `maxDays` dias cada (dias locais
 * `YYYY-MM-DD`). `from > to` ⇒ nenhuma fatia (tratamento que ainda não começou).
 */
export function splitDayWindow(
  from: string,
  to: string,
  maxDays: number = DOSE_DAYS_MAX_WINDOW
): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = []
  if (from > to || maxDays < 1) return out
  let start = from
  while (start <= to) {
    const end = shiftDay(start, maxDays - 1)
    const sliceTo = end < to ? end : to
    out.push({ from: start, to: sliceTo })
    start = shiftDay(sliceTo, 1)
  }
  return out
}

/**
 * Série do tratamento, ou `null` se o tratamento não é elegível (`isMeasureSeriesEligible`): a
 * medida escolhida (spec 100) manda; semanal OU injetável só vale para legado sem escolha.
 *
 * - Escada com 2+ etapas: uma etapa por degrau; prevista não vira faixa.
 * - Sem escada ou escada de 1 etapa (E-B6): 1 etapa sintética desde `start_date`, a vigente (AC-8b).
 * - Janela: da 1ª etapa iniciada (recortada ao piso) até `to`.
 * - Doses: só as do PRÓPRIO tratamento, pelo `protocol_id` da linha do fato (RC3 E-B1, R-299) —
 *   o "fora das etapas" do relatório subtrai esta soma das tomadas do mesmo tratamento.
 */
export function buildProtocolMeasureSeries({
  biomarkerType,
  protocol,
  medicines,
  steps,
  measures,
  doseDays,
  timezone,
  to,
  floor,
}: BuildProtocolMeasureSeriesArgs): ProtocolMeasureSeries | null {
  const medicine = medicines.find((m) => m.id === protocol.medicine_id) ?? null
  if (!isMeasureSeriesEligible(biomarkerType, protocol, medicine)) return null

  const { seriesSteps, firstStart } = _seriesSteps(protocol, medicines, steps, timezone, medicine)

  const byDay = new Map<string, { day: string; taken: number; missed: number }>()
  for (const r of doseDays) {
    if (r.protocol_id !== protocol.id) continue
    const d = byDay.get(r.day) ?? { day: r.day, taken: 0, missed: 0 }
    d.taken += r.taken_count
    d.missed += r.missed_count
    byDay.set(r.day, d)
  }

  const from = firstStart && (floor === undefined || firstStart > floor) ? firstStart : (floor ?? to)
  const series = buildTreatmentMeasureSeries({
    biomarkerType,
    measures,
    steps: seriesSteps,
    doseDays: [...byDay.values()],
    timezone,
    from,
    to,
  })
  const readings = buildStepReadings({ biomarkerType, measures, steps: series.steps, timezone, from, to })
  // Estado pelas leituras do tipo: no peso coincide com a série (1/dia); PA/glicemia contam cada leitura.
  return { series, state: pickMeasureSeriesState(readings), readings }
}
