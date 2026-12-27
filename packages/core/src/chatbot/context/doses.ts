import { normalizeText } from '../../services/anvisaDatabase'
import { isProtocolVigentOn, type AdherenceProtocol } from '../../utils/adherenceLogic'
import { parseISO } from '../../utils/dateUtils'
import { resolveInstanceMedicine } from '../../utils/instanceMedicine'
import { describeDose, localMoment, medicineName, shiftDay, shortDate } from './format'
import { UNAVAILABLE } from './types'
import type { ContextClock, ContextInstance, ContextLog, ContextMedicine, ContextProtocol, PatientContextInput } from './types'

const MINUTE_MS = 60_000
/** Diferença a partir da qual vale contar que a dose foi registrada em outro horário. */
const REGISTERED_APART_MINUTES = 15
const DEFAULT_TOLERANCE_MINUTES = 120

export interface DoseEntry {
  medicine: string
  /** "08:00", ou "23:30" com `isYesterday`. */
  time: string
  isYesterday: boolean
  /** Quantidade, só quando o mesmo remédio tem tratamentos com doses próprias. */
  amount: string
  registeredAt: string | null
  at: number
}

export interface DayDoses {
  registered: DoseEntry[]
  skipped: DoseEntry[]
  unregistered: DoseEntry[]
  upcoming: DoseEntry[]
}

function protocolsOn(input: PatientContextInput, dayOf: (protocol: ContextProtocol) => string): ContextProtocol[] {
  const kept = keptMedicines(input)
  return (input.protocols ?? []).filter(
    (p) => !p.archived_at && kept.has(p.medicine_id ?? '') && isProtocolVigentOn(p as AdherenceProtocol, dayOf(p))
  )
}

export const vigentProtocols = (input: PatientContextInput, clock: ContextClock) => protocolsOn(input, () => clock.today)

/** Em andamento ou com início marcado: a primeira dose de quem começa amanhã também é a próxima. */
export const vigentOrStartingProtocols = (input: PatientContextInput, clock: ContextClock) =>
  protocolsOn(input, ({ start_date }) => (start_date && start_date > clock.today ? start_date : clock.today))

/** Remédios não arquivados, por id. */
export function keptMedicines(input: PatientContextInput): Map<string, ContextMedicine> {
  return new Map((input.medicines ?? []).filter((m) => !m.archived_at).map((m) => [m.id ?? '', m]))
}

interface DoseSources {
  activeById: Map<string, ContextProtocol>
  medicinesById: Map<string, ContextMedicine>
  /** Quantidade, só para remédio usado em mais de um tratamento ativo. */
  amountOf: (quantity: number | null | undefined, protocolId: string | null | undefined, medicine: ContextMedicine | null) => string
}

function readSources(input: PatientContextInput, clock: ContextClock): DoseSources {
  const active = vigentProtocols(input, clock)
  const activeById = new Map(active.map((p) => [p.id, p]))
  const uses = new Map<string | null, number>()
  for (const { medicine_id } of active) uses.set(medicine_id, (uses.get(medicine_id) ?? 0) + 1)
  return {
    activeById,
    medicinesById: keptMedicines(input),
    amountOf: (quantity, protocolId, medicine) => {
      const protocol = activeById.get(protocolId ?? '')
      if (!protocol || (uses.get(protocol.medicine_id) ?? 0) < 2) return ''
      return describeDose(quantity, protocol.intake_unit, medicine).amount
    },
  }
}

/** Doses do dia em quatro grupos. O nome vem do remédio gravado na dose, não do atual do tratamento. */
export function groupDayDoses(input: PatientContextInput, clock: ContextClock): DayDoses {
  const sources = readSources(input, clock)
  const { activeById, medicinesById, amountOf } = sources
  const yesterday = shiftDay(clock.today, -1)
  const groups: DayDoses = { registered: [], skipped: [], unregistered: [], upcoming: [] }
  const logByInstance = new Map((input.logs ?? []).filter((l) => l.dose_instance_id).map((l) => [l.dose_instance_id, l]))
  const shownLogs = new Set<ContextLog>()

  for (const instance of input.doseInstances ?? []) {
    const moment = localMoment(instance.scheduled_for, clock.timezone)
    // Remédio excluído pela pessoa não sai no texto, nem pelo registro antigo.
    if (!moment || !medicinesById.has(instance.medicine_id ?? '')) continue
    if (moment.day !== clock.today && moment.day !== yesterday) continue
    const isYesterday = moment.day === yesterday
    const log = logByInstance.get(instance.id ?? '')
    const hasLogToday = Boolean(log && localMoment(log.taken_at, clock.timezone)?.day === clock.today)
    const group = groupOf(instance, isYesterday, activeById.has(instance.protocol_id ?? ''), hasLogToday, clock)
    if (!group) continue
    if (log) shownLogs.add(log)
    const { medicine } = resolveInstanceMedicine<ContextMedicine>(instance, { medicinesById })
    groups[group].push({
      medicine: medicineName(medicine),
      time: moment.time,
      isYesterday,
      amount: amountOf(instance.expected_dose, instance.protocol_id, medicine),
      registeredAt: group === 'registered' && log ? registeredApart(instance, log, clock) : null,
      at: parseISO(instance.scheduled_for).getTime(),
    })
  }
  groups.registered.push(...looseEntries((input.logs ?? []).filter((log) => !shownLogs.has(log)), sources, clock))
  for (const list of Object.values(groups) as DoseEntry[][]) list.sort((a, b) => a.at - b.at)
  return groups
}

/** Uso sem horário marcado, ou registro de uma ocorrência fora da janela lida. */
function looseEntries(logs: ContextLog[], { medicinesById, amountOf }: DoseSources, clock: ContextClock): DoseEntry[] {
  return logs.flatMap((log) => {
    const moment = localMoment(log.taken_at, clock.timezone)
    const kept = medicinesById.get(log.medicine_id ?? '')
    if (moment?.day !== clock.today || !kept) return []
    return [{
      medicine: medicineName(kept),
      time: moment.time,
      isYesterday: false,
      amount: amountOf(log.quantity_taken, log.protocol_id, kept),
      registeredAt: null,
      at: parseISO(log.taken_at).getTime(),
    }]
  })
}

function groupOf(
  instance: ContextInstance,
  isYesterday: boolean,
  isActive: boolean,
  hasLogToday: boolean,
  clock: ContextClock
): keyof DayDoses | null {
  // De ontem só interessa o que foi registrado hoje ou ainda está na tolerância.
  if (instance.status === 'taken') return !isYesterday || hasLogToday ? 'registered' : null
  if (!isActive) return null
  if (instance.status === 'skipped_user') return isYesterday ? null : 'skipped'
  if (instance.status !== 'pending' && instance.status !== 'missed') return null
  const lateMinutes = (clock.now.getTime() - parseISO(instance.scheduled_for).getTime()) / MINUTE_MS
  if (isYesterday) {
    const tolerance = instance.tolerance_minutes ?? DEFAULT_TOLERANCE_MINUTES
    return instance.status === 'pending' && lateMinutes <= tolerance ? 'unregistered' : null
  }
  return lateMinutes > 0 || instance.status === 'missed' ? 'unregistered' : 'upcoming'
}

function registeredApart(instance: ContextInstance, log: ContextLog, clock: ContextClock): string | null {
  const apart = Math.abs(parseISO(log.taken_at).getTime() - parseISO(instance.scheduled_for).getTime()) / MINUTE_MS
  return apart >= REGISTERED_APART_MINUTES ? (localMoment(log.taken_at, clock.timezone)?.time ?? null) : null
}

function describeEntry(entry: DoseEntry, clock: ContextClock): string {
  const amount = entry.amount && ` (${entry.amount})`
  if (entry.isYesterday) {
    // A data junto da hora: solta, a palavra "ontem" se perde na resposta e a dose parece ser de hoje.
    const day = shortDate(shiftDay(clock.today, -1), clock)
    const registeredToday = entry.registeredAt ? `, registrada hoje às ${entry.registeredAt}` : ''
    return `${entry.medicine}${amount}, dose de ontem (${day}, ${entry.time})${registeredToday}`
  }
  const registered = entry.registeredAt ? ` (registrada às ${entry.registeredAt})` : ''
  return `${entry.medicine} ${entry.time}${amount}${registered}`
}

function groupLine(title: string, entries: DoseEntry[], limit: number, clock: ContextClock): string[] {
  if (!entries.length) return []
  const rest = entries.length - limit
  return [`${title}: ${entries.slice(0, limit).map((entry) => describeEntry(entry, clock)).join('; ')}${rest > 0 ? `; e mais ${rest}` : ''}`]
}

export function dosesBlock(input: PatientContextInput, clock: ContextClock, limit: number): string[] {
  if (input.unavailable?.includes('doses')) return [`DOSES DE HOJE: ${UNAVAILABLE}`]
  const { registered, skipped, unregistered, upcoming } = groupDayDoses(input, clock)
  const lines = [
    ...groupLine('Registradas', registered, limit, clock),
    ...groupLine('Puladas pelo paciente', skipped, limit, clock),
    ...groupLine('Horário passado, sem registro', unregistered, limit, clock),
    ...groupLine('Ainda por vir', upcoming, limit, clock),
  ]
  return ['DOSES DE HOJE', ...(lines.length ? lines : ['Nenhuma dose marcada para hoje'])]
}

/** Dia, parte do dia ou hipótese: a pergunta pode ser sobre outra dose que não a sem registro. */
const OTHER_MOMENT =
  /\b(anteontem|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana|mes|manha|almoco|tarde|noite|jantar|dormir|se eu (esquecer|perder|pular))\b|\b\d{1,2}\/\d{1,2}\b/

/** Palavras do nome que a pergunta traz; pedaços curtos ("D", "de") não identificam remédio. */
function mentionedWords(name: string, text: string): number {
  const words = normalizeText(name).split(/[^a-z0-9]+/).filter((w) => w.length > 2 || /[a-z]\d|\d[a-z]/.test(w))
  return words.filter((word) => new RegExp(`\\b${word}s?\\b`).test(text)).length
}

/** Dose citável na resposta de dose esquecida: só quando há uma sem registro e a pergunta não aponta outra. */
export function findMissedDose(
  input: PatientContextInput,
  clock: ContextClock,
  message: string
): { medicine: string; time: string } | null {
  if (input.unavailable?.includes('doses')) return null
  const { unregistered } = groupDayDoses(input, clock)
  if (unregistered.length !== 1) return null
  const [dose] = unregistered
  const text = normalizeText(message)
  if (OTHER_MOMENT.test(text) || /\bontem\b/.test(text) !== dose.isYesterday) return null
  const asked = /\b(\d{1,2})\s*(?:h|:)\s*(\d{2})?/.exec(text)
  if (asked && Number(asked[1]) * 60 + Number(asked[2] ?? 0) !== minutesOf(dose.time)) return null
  // Outro remédio citado tanto quanto o da dose ("insulina" com duas insulinas) deixa dúvida: não cita.
  const mentioned = mentionedWords(dose.medicine, text)
  const others = (input.medicines ?? []).map((m) => medicineName(m)).filter((name) => name !== dose.medicine)
  if (others.some((name) => mentionedWords(name, text) >= Math.max(mentioned, 1))) return null
  return { medicine: dose.medicine, time: dose.isYesterday ? `${dose.time} de ontem` : dose.time }
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}
