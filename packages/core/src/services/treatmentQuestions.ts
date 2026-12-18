// Perguntas de cadastro legado na Hoje (spec 135 fatia B): unidade da dose do injetável e frequência
// incoerente com a molécula declarada. Regras puras: decidem SE perguntar; nunca propõem valor (ADR-137).

import { classifyWedge } from './trackedMeasure'

export interface QuestionProtocolInput {
  dosage_per_intake?: number | string | null
  intake_unit?: string | null
  frequency?: string | null
  interval_days?: number | null
  weekdays?: unknown[] | null
  time_schedule?: unknown[] | null
}

export interface QuestionMedicineInput {
  presentation?: string | null
  active_ingredient?: string | null
  therapeutic_class_code?: string | null
  dosage_unit?: string | null
}

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && value.trim() === '') return null
  const n = typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value
  return Number.isFinite(n) ? n : null
}

/**
 * B2: injetável sem unidade na dose e dose diferente de 1 ⇒ a Hoje pergunta "A dose está em quê?".
 * Dose 1 lê igual em mg-por-caneta e em aplicações; vazia/0 não é pergunta de unidade.
 */
export function needsDoseUnitQuestion(medicine: QuestionMedicineInput | null | undefined, protocol: QuestionProtocolInput | null | undefined): boolean {
  if (!medicine || !protocol || medicine.presentation !== 'injetavel') return false
  if (protocol.intake_unit) return false
  // O card oferece mg ou UI (a unidade da concentração): mcg, g, un ou sem unidade não têm opção certa.
  const strength = String(medicine.dosage_unit ?? '').toLowerCase()
  if (!strength.startsWith('mg') && !strength.startsWith('ui')) return false
  const dose = toNumber(protocol.dosage_per_intake)
  return dose !== null && dose > 0 && dose !== 1
}

export type GlpMolecule = 'semaglutida' | 'tirzepatida' | 'liraglutida'

const MOLECULE_STEMS: ReadonlyArray<[string, GlpMolecule]> = [
  ['semaglut', 'semaglutida'],
  ['tirzepat', 'tirzepatida'],
  ['liraglut', 'liraglutida'],
]

/**
 * Molécula pelo princípio ativo do cadastro (catálogo ou declarado pela pessoa) — nunca pelo nome do
 * remédio nem pelo código de classe (ADR-146: `A10S` cobre as três). Mais de uma molécula ⇒ null.
 */
export function moleculeOf(medicine: QuestionMedicineInput | null | undefined): GlpMolecule | null {
  const raw = medicine?.active_ingredient
  if (!raw) return null
  const text = raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const found = MOLECULE_STEMS.filter(([stem]) => text.includes(stem)).map(([, m]) => m)
  return found.length === 1 ? found[0] : null
}

export type FrequencyContradiction = 'not_weekly' | 'weekly_multiple_times'

function isWeekly(p: QuestionProtocolInput): boolean {
  if (p.frequency === 'semanal') return true
  return p.frequency === 'intervalo_dias' && p.interval_days === 7
}

function isWeeklyGlp1(medicine: QuestionMedicineInput): boolean {
  if (medicine.presentation !== 'injetavel') return false
  const molecule = moleculeOf(medicine)
  if (molecule !== 'semaglutida' && molecule !== 'tirzepatida') return false
  return !medicine.therapeutic_class_code || classifyWedge(medicine.therapeutic_class_code) === 'glp1_antiobesidade'
}

function weeklyContradiction(p: QuestionProtocolInput): FrequencyContradiction | null {
  const times = Array.isArray(p.time_schedule) ? p.time_schedule.length : 0
  const days = Array.isArray(p.weekdays) ? p.weekdays.length : 0
  return times > 1 || days > 1 ? 'weekly_multiple_times' : null
}

/**
 * C4: semaglutida ou tirzepatida injetável cadastrada fora do semanal, ou semanal com mais de um
 * horário/dia ⇒ contradição a apontar. Liraglutida (diária), oral, sob demanda, cadência longa
 * (≥ 7 dias, ex.: mensal) e molécula desconhecida ⇒ null. O código de classe só confirma que é GLP-1.
 */
export function frequencyContradiction(
  medicine: QuestionMedicineInput | null | undefined,
  protocol: QuestionProtocolInput | null | undefined,
): FrequencyContradiction | null {
  if (!medicine || !protocol || !isWeeklyGlp1(medicine)) return null
  if (!protocol.frequency || protocol.frequency === 'quando_necessário') return null
  if (isWeekly(protocol)) return weeklyContradiction(protocol)
  const longCadence = protocol.frequency === 'intervalo_dias' && (protocol.interval_days ?? 0) > 7
  return longCadence ? null : 'not_weekly'
}
