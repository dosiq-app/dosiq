/**
 * Texto dos pushes de relatório de adesão (matriz de copy aprovada).
 *
 * Forma: sem emoji, sem elogio nem cobrança, "sem registro" (nunca "perdida"); nome de remédio como
 * cadastrado; no máximo 2 nomes + "e mais N"; título ≤ 40 e corpo ≤ 120 caracteres. O primeiro nome
 * da usuária prefixa o título só quando ela o preencheu e ele cabe no limite.
 */
import type { ConcentratedGaps, DayShift, TimingShift } from './reportDetectors'

export const TITLE_MAX = 40
export const BODY_MAX = 120

export interface ReportCopy {
  title: string
  body: string
}

export interface DailyMissedDose {
  medicineName: string
  scheduleTime: string
}

export type ReportCopyInput =
  | { kind: 'daily'; missed: ReadonlyArray<DailyMissedDose> }
  | { kind: 'weekly_timing'; shift: TimingShift; canPrefill: boolean }
  | { kind: 'weekly_gaps'; gaps: ConcentratedGaps }
  | { kind: 'monthly'; monthKey: string; taken: number; due: number; measures: number }

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const SHIFT_LABEL: Record<DayShift, string> = { morning: 'manhã', afternoon: 'tarde', night: 'noite' }

/** Primeiro token de `display_name`; vazio ⇒ null (sem fallback genérico). */
export function firstNameOf(displayName: string | null | undefined): string | null {
  const token = (displayName ?? '').trim().split(/\s+/)[0]
  return token ? token : null
}

function uniqueInOrder(values: ReadonlyArray<string>): string[] {
  return [...new Set(values)]
}

/** "A", "A e B", "A, B e mais N". */
export function listNames(names: ReadonlyArray<string>): string {
  const unique = uniqueInOrder(names)
  if (unique.length <= 1) return unique[0] ?? ''
  if (unique.length === 2) return `${unique[0]} e ${unique[1]}`
  return `${unique[0]}, ${unique[1]} e mais ${unique.length - 2}`
}

function joinTimes(times: ReadonlyArray<string>): string {
  const sorted = uniqueInOrder([...times].sort())
  if (sorted.length <= 1) return sorted[0] ?? ''
  return `${sorted.slice(0, -1).join(', ')} e ${sorted[sorted.length - 1]}`
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

/** Prefixa o primeiro nome; `lowerFirst` quando o título começa por palavra comum da frase. */
function withName(title: string, firstName: string | null, lowerFirst: boolean): string {
  if (!firstName) return title
  const rest = lowerFirst ? title.charAt(0).toLowerCase() + title.slice(1) : title
  const named = `${firstName}, ${rest}`
  return named.length <= TITLE_MAX ? named : title
}

function dailyCopy(missed: ReadonlyArray<DailyMissedDose>, firstName: string | null): ReportCopy | null {
  if (missed.length === 0) return null
  const n = missed.length
  const title = n === 1 ? 'Ontem ficou 1 dose sem registro' : `Ontem ficaram ${n} doses sem registro`
  const names = uniqueInOrder(missed.map((d) => d.medicineName))
  const what = names.length === 1 ? `${names[0]}, ${joinTimes(missed.map((d) => d.scheduleTime))}` : listNames(names)
  return { title: withName(title, firstName, true), body: `${truncate(what, BODY_MAX - 22)}. Toque para revisar.` }
}

function timingCopy(shift: TimingShift, canPrefill: boolean, firstName: string | null): ReportCopy {
  const suffix = `: lembrete às ${shift.scheduleTime}`
  const title = `${truncate(shift.medicineName, TITLE_MAX - suffix.length)}${suffix}`
  const ask = canPrefill ? 'Quer ajustar o horário?' : 'Quer revisar o horário?'
  return {
    title: withName(title, firstName, false),
    body: `Nas últimas 4 semanas você registrou por volta de ${shift.proposedTime}. ${ask}`,
  }
}

function gapsCopy(gaps: ConcentratedGaps, firstName: string | null): ReportCopy {
  if (gaps.kind === 'shift') {
    const label = SHIFT_LABEL[gaps.shift]
    return {
      title: withName(`Doses da ${label} sem registro`, firstName, true),
      body: `${gaps.missed} de ${gaps.due} doses da ${label} ficaram sem registro nesta semana. Quer revisar o horário?`,
    }
  }
  const suffix = `: ${gaps.missed} doses sem registro`
  return {
    title: withName(`${truncate(gaps.medicineName, TITLE_MAX - suffix.length)}${suffix}`, firstName, false),
    body: `${gaps.missed} de ${gaps.due} nesta semana. Quer revisar o horário ou o lembrete?`,
  }
}

function monthlyCopy(monthKey: string, taken: number, due: number, measures: number, firstName: string | null): ReportCopy | null {
  if (due <= 0) return null
  const month = MONTHS[Number(monthKey.slice(5, 7)) - 1] ?? ''
  const tail = 'Relatório pronto para compartilhar com quem te acompanha.'
  const fact =
    measures > 0
      ? `${taken} de ${due} doses e ${measures} ${measures === 1 ? 'medida registrada' : 'medidas registradas'}.`
      : `${taken} de ${due} doses registradas como tomadas.`
  return { title: withName(`Seu resumo de ${month}`, firstName, true), body: `${fact} ${tail}` }
}

/** Copy do cenário, ou null quando a matriz manda não enviar. */
export function buildReportCopy(input: ReportCopyInput, displayName?: string | null): ReportCopy | null {
  const firstName = firstNameOf(displayName)
  switch (input.kind) {
    case 'daily':
      return dailyCopy(input.missed, firstName)
    case 'weekly_timing':
      return timingCopy(input.shift, input.canPrefill, firstName)
    case 'weekly_gaps':
      return gapsCopy(input.gaps, firstName)
    case 'monthly':
      return monthlyCopy(input.monthKey, input.taken, input.due, input.measures, firstName)
    default:
      return null
  }
}
