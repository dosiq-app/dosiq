import { getProtocolDays, type AdherenceProtocol } from '../../utils/adherenceLogic'
import { getUserTime, parseISO } from '../../utils/dateUtils'
import { getKnownInjectionSiteLabel, isInjectable } from '../../utils/injectionSites'
import { listUpcomingDoses, type UpcomingDoseProtocol } from '../../utils/upcomingDoses'
import { formatFrequencyLabel } from '../../schemas/protocolSchema'
import { normalizeText } from '../../services/anvisaDatabase'
import { keptMedicines, vigentOrStartingProtocols, vigentProtocols } from './doses'
import {
  cleanName, dateWithWeekday, daysAgo, describeDose, fullDose, joinPt, localMoment, lowerFirst, medicineName, shiftDay, shortDate,
} from './format'
import { UNAVAILABLE } from './types'
import type { ContextClock, ContextMedicine, ContextProtocol, ContextStep, PatientContextInput } from './types'

const DAILY = new Set(['diário', 'diario', 'daily', 'diariamente'])
const AS_NEEDED = 'quando_necessário'
/** Próximas ocorrências lidas para achar a primeira ainda sem registro. */
const LOOKAHEAD = 4

export interface TreatmentLimits {
  treatments: number
  /** Etapas por escada; 0 tira a linha de etapas. */
  steps: number
}

const DAY_NAMES: Record<string, string> = {
  domingo: 'domingo', segunda: 'segunda-feira', terca: 'terça-feira', quarta: 'quarta-feira',
  quinta: 'quinta-feira', sexta: 'sexta-feira', sabado: 'sábado',
}

function cadence(protocol: ContextProtocol): string {
  const frequency = protocol.frequency ?? ''
  if (frequency === AS_NEEDED) return 'quando necessário, sem horário marcado'
  const times = protocol.time_schedule ?? []
  const at = times.length ? `às ${joinPt(times)}` : 'sem horário marcado'
  if (DAILY.has(frequency)) return `todo dia ${at}`
  const days = getProtocolDays(protocol as AdherenceProtocol).map((d) => DAY_NAMES[normalizeText(d).split('-')[0]] ?? d)
  if ((frequency === 'semanal' || frequency === 'personalizado') && days.length) return `toda semana, ${joinPt(days)} ${at}`
  if (frequency === 'dias_alternados') return `dia sim, dia não, ${at}`
  return `${lowerFirst(formatFrequencyLabel(frequency, protocol.interval_days)) || 'frequência não informada'}, ${at}`
}

/** Princípio ativo e classe, sem repetir o que o nome já diz. */
function about(medicine: ContextMedicine | null): string {
  const name = normalizeText(medicineName(medicine))
  const ingredient = cleanName(medicine?.active_ingredient)
  const group = cleanName(medicine?.therapeutic_class)
  const details = [
    ingredient && !normalizeText(ingredient).includes(name) ? lowerFirst(ingredient) : '',
    group && !name.includes(normalizeText(group)) ? lowerFirst(group) : '',
  ].filter(Boolean)
  return details.length ? ` [${details.join(', ')}]` : ''
}

type KeptMedicines = ReturnType<typeof keptMedicines>

/** Nome do remédio de um fato quando não é o do tratamento hoje; o excluído pela pessoa não é citado. */
function otherName(
  id: string | null | undefined,
  used: ContextMedicine | null | undefined,
  medicine: ContextMedicine | null,
  kept: KeptMedicines
): string {
  if (!used || medicineName(used) === medicineName(medicine)) return ''
  return kept.has(id ?? '') ? medicineName(used) : 'com outro remédio'
}

function lastUseLine(protocol: ContextProtocol, medicine: ContextMedicine | null, clock: ContextClock, kept: KeptMedicines): string {
  const isInjection = isInjectable(medicine)
  const noun = isInjection ? 'aplicação' : 'tomada'
  const log = protocol.last_log?.[0]
  const moment = log && localMoment(log.taken_at, clock.timezone)
  if (!log || !moment) return `  Nenhuma ${noun} registrada`
  const usedMedicine = log.medicine ?? medicine
  const details = isInjection
    ? [
        describeDose(log.quantity_taken, protocol.intake_unit, usedMedicine).amount,
        lowerFirst(getKnownInjectionSiteLabel(log.injection_site) ?? ''),
      ]
    : []
  details.unshift(otherName(log.medicine_id, log.medicine, medicine, kept))
  const when = `${dateWithWeekday(moment.day, clock)}, às ${moment.time} (${daysAgo(moment.day, clock)})`
  return `  Última ${noun} registrada: ${[when, ...details].filter(Boolean).join(', ')}`
}

/**
 * Primeira ocorrência futura ainda sem registro. A função de próximas doses lê o relógio da
 * máquina: recebe o agora e o início das etapas já no relógio da agenda, para o servidor em UTC e
 * o aparelho darem a mesma resposta.
 */
function nextDose(protocol: ContextProtocol, input: PatientContextInput, clock: ContextClock) {
  const steps = (protocol.titration_steps ?? []).map((step) => {
    const start = step.started_at ? parseISO(step.started_at) : null
    const isValid = start !== null && !Number.isNaN(start.getTime())
    return { ...step, started_at: isValid ? getUserTime(start, clock.timezone).toISOString() : null }
  })
  const settled = new Set(
    (input.doseInstances ?? [])
      .filter((i) => i.protocol_id === protocol.id && i.status !== 'pending')
      .map((i) => localMoment(i.scheduled_for, clock.timezone))
      .map((moment) => moment && `${moment.day} ${moment.time}`)
  )
  const source = { ...protocol, titration_steps: steps } as unknown as UpcomingDoseProtocol
  return listUpcomingDoses(source, LOOKAHEAD, clock.wall).find(({ date, time }) => !settled.has(`${date} ${time}`))
}

function nextDoseLine(protocol: ContextProtocol, medicine: ContextMedicine | null, input: PatientContextInput, clock: ContextClock): string[] {
  const next = nextDose(protocol, input, clock)
  if (!next) return []
  // Sem as etapas, a dose da data pode ser outra: informa só quando.
  const showAmount = isInjectable(medicine) && !input.unavailable?.includes('steps')
  const amount = showAmount ? describeDose(next.dose, protocol.intake_unit, medicine).amount : ''
  return [`  Próxima dose agendada: ${[`${dateWithWeekday(next.date, clock)}, às ${next.time}`, amount].filter(Boolean).join(', ')}`]
}

function stepStatus(step: ContextStep, previous: ContextStep | undefined, clock: ContextClock): string {
  if (step.status === 'completed') return 'concluída'
  if (step.status === 'pending_confirmation') return 'aguardando confirmação no app'
  if (step.status === 'current') {
    const since = step.started_at ? localMoment(step.started_at, clock.timezone) : null
    return ['atual', since && `desde ${shortDate(since.day, clock)}`, !step.duration_days && 'sem data de término'].filter(Boolean).join(', ')
  }
  if (previous?.status !== 'current') return 'depois'
  const start = previous.started_at ? localMoment(previous.started_at, clock.timezone) : null
  const due = start && previous.duration_days ? shiftDay(start.day, previous.duration_days) : null
  // Troca de remédio só vale confirmada; mudança de dose no mesmo remédio segue a data.
  const needsConfirmation = step.medicine_id !== previous.medicine_id
  return [
    'seguinte',
    due && due >= clock.today && `prevista para ${shortDate(due, clock)}`,
    needsConfirmation && 'depois de confirmar a troca no app',
  ].filter(Boolean).join(', ')
}

function stepsLine(
  protocol: ContextProtocol,
  medicine: ContextMedicine | null,
  clock: ContextClock,
  kept: KeptMedicines,
  limit: number
): string[] {
  const steps = [...(protocol.titration_steps ?? [])].sort((a, b) => a.position - b.position)
  if (!steps.length || limit <= 0) return []
  const current = Math.max(0, steps.findIndex((s) => s.status === 'current'))
  // Recorte em volta da etapa atual: a de antes e as seguintes dizem mais que as antigas.
  const start = Math.max(0, Math.min(current - 1, steps.length - limit))
  const shown = steps.slice(start, start + limit).map((step, index) => {
    const dose = describeDose(step.dose, step.intake_unit === 'cp' ? null : step.intake_unit, step.medicine ?? medicine)
    const label = [otherName(step.medicine_id, step.medicine, medicine, kept), fullDose(dose)].filter(Boolean).join(' ')
    return `${start + index + 1}ª ${label} (${stepStatus(step, steps[start + index - 1], clock)})`
  })
  const hidden = steps.length - shown.length
  return [`  Etapas cadastradas: ${shown.join('; ')}${hidden > 0 ? ` (lista incompleta: ${countOut(hidden)})` : ''}`]
}

const countOut = (n: number) => (n === 1 ? '1 ficou de fora' : `${n} ficaram de fora`)

/** Remédios ditos quando vários caem no mesmo horário. */
const MAX_TIED = 5

function dayLabel(day: string, clock: ContextClock): string {
  if (day === clock.today) return 'hoje'
  return day === shiftDay(clock.today, 1) ? `amanhã, ${shortDate(day, clock)}` : dateWithWeekday(day, clock)
}

/**
 * A próxima dose entre todos os tratamentos com horário, já escolhida: o modelo erra ao comparar
 * datas. Empate de horário cita todos os remédios.
 */
export function nextDoseBlock(input: PatientContextInput, clock: ContextClock): string[] {
  if (input.unavailable?.some((block) => block === 'treatments' || block === 'doses')) return [`PRÓXIMA DOSE: ${UNAVAILABLE}`]
  const scheduled = ordered(vigentOrStartingProtocols(input, clock))
  if (!scheduled.length) return []
  const medicinesById = keptMedicines(input)
  const doses = scheduled.flatMap((protocol) => {
    const next = nextDose(protocol, input, clock)
    const medicine = medicineName(medicinesById.get(protocol.medicine_id ?? ''))
    return next ? [{ medicine, date: next.date, time: next.time, key: `${next.date} ${next.time}` }] : []
  })
  if (!doses.length) return ['PRÓXIMA DOSE: nenhuma com horário marcado']
  const first = doses.reduce((a, b) => (b.key < a.key ? b : a))
  const names = [...new Set(doses.filter((dose) => dose.key === first.key).map((dose) => dose.medicine))]
  const hidden = names.length - MAX_TIED
  const shown = hidden > 0 ? `${names.slice(0, MAX_TIED).join(', ')} e mais ${hidden}` : joinPt(names)
  return [`PRÓXIMA DOSE: ${shown}, ${dayLabel(first.date, clock)}, às ${first.time}`]
}

/** Com plano primeiro, na ordem de cadastro; tratamentos do mesmo plano ficam juntos. */
function ordered(protocols: ContextProtocol[]): ContextProtocol[] {
  const planOf = (p: ContextProtocol) => cleanName(p.treatment_plan?.name)
  const plans = [...new Set(protocols.map(planOf).filter(Boolean))]
  return [...plans.flatMap((plan) => protocols.filter((p) => planOf(p) === plan)), ...protocols.filter((p) => !planOf(p))]
}

export function treatmentsBlock(input: PatientContextInput, clock: ContextClock, limits: TreatmentLimits): string[] {
  if (input.unavailable?.includes('treatments')) return [`TRATAMENTOS ATIVOS: ${UNAVAILABLE}`]
  const active = ordered(vigentProtocols(input, clock))
  if (!active.length) {
    return [`TRATAMENTOS ATIVOS: 0 (${input.protocols?.length ? 'nenhum em andamento agora' : 'nenhum tratamento cadastrado ainda'})`]
  }
  const medicinesById = keptMedicines(input)
  const shown = active.slice(0, limits.treatments)
  const hidden = active.length - shown.length
  const lines = [`TRATAMENTOS ATIVOS: ${active.length}${hidden > 0 ? ` (lista incompleta: ${countOut(hidden)})` : ''}`]
  if (input.unavailable?.includes('steps')) lines.push(`Etapas: ${UNAVAILABLE}`)
  for (const protocol of shown) {
    const medicine = medicinesById.get(protocol.medicine_id ?? '') ?? null
    const plan = cleanName(protocol.treatment_plan?.name)
    const isRepeated = active.filter((p) => p.medicine_id === protocol.medicine_id).length > 1
    const labels = [
      plan && `, plano "${plan}"`,
      isRepeated && cleanName(protocol.name) && `, tratamento "${cleanName(protocol.name)}"`,
    ].filter(Boolean).join('')
    const dose = fullDose(describeDose(protocol.dosage_per_intake, protocol.intake_unit, medicine))
    lines.push(`- ${medicineName(medicine)}${about(medicine)}${labels}: ${[cadence(protocol), dose].filter(Boolean).join(', ')}`)
    if (DAILY.has(protocol.frequency ?? '')) {
      lines.push(...stepsLine(protocol, medicine, clock, medicinesById, limits.steps))
      continue
    }
    lines.push(lastUseLine(protocol, medicine, clock, medicinesById), ...nextDoseLine(protocol, medicine, input, clock))
    lines.push(...stepsLine(protocol, medicine, clock, medicinesById, limits.steps))
  }
  return lines
}
