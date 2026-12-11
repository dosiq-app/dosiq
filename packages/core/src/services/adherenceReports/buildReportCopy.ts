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

/** Diário e semanal são contextuais (só saem com algo a revisar); só o mensal é "Resumo". */
const REVIEW_PREFIX = 'Revisar: '

/** Título de relatório: prefixo (assinatura do tipo) + assunto truncado ao limite. */
function reportTitle(prefix: string, subject: string): string {
  return `${prefix}${truncate(subject, TITLE_MAX - prefix.length)}`
}

function dailyCopy(missed: ReadonlyArray<DailyMissedDose>): ReportCopy | null {
  if (missed.length === 0) return null
  const n = missed.length
  const subject = n === 1 ? '1 dose de ontem' : `${n} doses de ontem`
  const names = uniqueInOrder(missed.map((d) => d.medicineName))
  const what = names.length === 1 ? `${names[0]}, ${joinTimes(missed.map((d) => d.scheduleTime))}` : listNames(names)
  const tail = ', sem registro. Toque para revisar.'
  return { title: reportTitle(REVIEW_PREFIX, subject), body: `${truncate(what, BODY_MAX - tail.length)}${tail}` }
}

function timingCopy(shift: TimingShift, canPrefill: boolean): ReportCopy {
  const ask = canPrefill ? 'Quer ajustar o horário?' : 'Quer revisar o horário?'
  return {
    title: reportTitle(REVIEW_PREFIX, `horário de ${shift.medicineName}`),
    body: `Nas últimas 4 semanas você registrou por volta de ${shift.proposedTime}. ${ask}`,
  }
}

function gapsCopy(gaps: ConcentratedGaps): ReportCopy {
  if (gaps.kind === 'shift') {
    const label = SHIFT_LABEL[gaps.shift]
    return {
      title: reportTitle(REVIEW_PREFIX, `doses da ${label}`),
      body: `${gaps.missed} de ${gaps.due} doses da ${label} ficaram sem registro nesta semana. Quer revisar o horário?`,
    }
  }
  const tail = ' ficaram sem registro. Quer revisar o horário?'
  const head = `${gaps.missed} de ${gaps.due} doses de `
  return {
    title: `${REVIEW_PREFIX}${truncate(gaps.medicineName, TITLE_MAX - REVIEW_PREFIX.length - ' nesta semana'.length)} nesta semana`,
    body: `${head}${truncate(gaps.medicineName, BODY_MAX - head.length - tail.length)}${tail}`,
  }
}

function monthlyCopy(monthKey: string, taken: number, due: number, measures: number): ReportCopy | null {
  if (due <= 0) return null
  const month = MONTHS[Number(monthKey.slice(5, 7)) - 1] ?? ''
  const tail = 'Relatório pronto para compartilhar com quem te acompanha.'
  const fact =
    measures > 0
      ? `${taken} de ${due} doses e ${measures} ${measures === 1 ? 'medida registrada' : 'medidas registradas'}.`
      : `${taken} de ${due} doses registradas como tomadas.`
  return { title: `Resumo de ${month}`, body: `${fact} ${tail}` }
}

/** Copy do cenário, ou null quando a matriz manda não enviar. */
/**
 * O título não leva o nome do paciente: o prefixo ("Revisar:" nos contextuais, "Resumo de" no
 * mensal) é a assinatura do relatório; o nome caberia só às vezes no limite de 40 e, na tela de
 * bloqueio, nome + remédio expõe demais.
 */
export function buildReportCopy(input: ReportCopyInput): ReportCopy | null {
  switch (input.kind) {
    case 'daily':
      return dailyCopy(input.missed)
    case 'weekly_timing':
      return timingCopy(input.shift, input.canPrefill)
    case 'weekly_gaps':
      return gapsCopy(input.gaps)
    case 'monthly':
      return monthlyCopy(input.monthKey, input.taken, input.due, input.measures)
    default:
      return null
  }
}
