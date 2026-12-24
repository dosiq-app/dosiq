/**
 * Contexto do paciente em texto para o modelo (CON-028, ADR-074, ADR-148).
 *
 * Função pura: recebe o que o fetcher leu e não busca nada. As conclusões vão prontas (dia da
 * semana, "há N dias", diferença em palavras, data em que o estoque acaba), porque o modelo erra
 * conta e comparação.
 *
 * Nunca leva id, e-mail ou contato. O texto cabe em `MAX_CONTEXT_CHARS`: um servidor anterior a esta
 * versão recusa contexto maior enviado pelo app.
 */
import { calculateAge } from '../utils/profile'
import { formatLocalDate, getRawNow, getUserTime } from '../utils/dateUtils'
import { DEFAULT_TIMEZONE } from '../schemas/userSettingsSchema'
import { timezoneCityLabel } from '../utils/timezoneUtils'
import { dosesBlock, findMissedDose } from './context/doses'
import { cleanName, weekdayOf } from './context/format'
import { measuresBlock } from './context/measures'
import { stockBlock } from './context/stock'
import { treatmentsBlock } from './context/treatments'
import { UNAVAILABLE, type ContextClock, type PatientContextInput } from './context/types'

export const MAX_CONTEXT_CHARS = 4000

interface Limits {
  doses: number
  treatments: number
  steps: number
  measures: boolean
  stock: number
}

const FULL: Limits = { doses: 40, treatments: 12, steps: 6, measures: true, stock: 5 }

/** Do que se corta primeiro ao que se corta por último: estoque, medidas, etapas, tratamentos, doses. */
const CUTS: Limits[] = [
  FULL,
  { ...FULL, stock: 2 },
  { ...FULL, stock: 0 },
  { ...FULL, stock: 0, measures: false },
  { ...FULL, stock: 0, measures: false, steps: 2 },
  { ...FULL, stock: 0, measures: false, steps: 0 },
  ...[9, 6, 3].map((treatments) => ({ ...FULL, stock: 0, measures: false, steps: 0, treatments })),
  { doses: 6, treatments: 3, steps: 0, measures: false, stock: 0 },
]

function readClock(timezone: string): ContextClock {
  const now = getRawNow()
  const wall = getUserTime(now, timezone)
  return { now, wall, today: formatLocalDate(wall), timezone }
}

function personLines(input: PatientContextInput, clock: ContextClock): string[] {
  const name = cleanName(input.profile?.display_name)
  const age = calculateAge(input.profile?.birth_date)
  const person = [name, age != null && `${age} anos`].filter(Boolean).join(', ')
  const [year, month, day] = clock.today.split('-')
  const time = `${String(clock.wall.getHours()).padStart(2, '0')}:${String(clock.wall.getMinutes()).padStart(2, '0')}`
  const city = clock.timezone === DEFAULT_TIMEZONE ? 'São Paulo' : timezoneCityLabel(clock.timezone)
  return [
    'DADOS DO PACIENTE',
    ...(person ? [`Paciente: ${person}`] : []),
    `Agora: ${weekdayOf(clock.today)}, ${day}/${month}/${year}, ${time} (horário de ${city})`,
  ]
}

function adherenceBlock({ stats, unavailable }: PatientContextInput): string[] {
  if (unavailable?.includes('adherence')) return [`ADESÃO: ${UNAVAILABLE}`]
  if (stats?.adherence == null) return []
  return [`ADESÃO: ${Math.round(stats.adherence * 100)}% nos últimos 30 dias (o app não calcula outro período aqui)`]
}

function render(input: PatientContextInput, clock: ContextClock, limits: Limits): string {
  return [
    personLines(input, clock),
    dosesBlock(input, clock, limits.doses),
    treatmentsBlock(input, clock, limits),
    limits.measures ? measuresBlock(input, clock) : ['MEDIDAS: fora desta lista por falta de espaço'],
    adherenceBlock(input),
    stockBlock(input, clock, limits.stock),
  ]
    .filter((lines) => lines.length > 0)
    .map((lines) => lines.join('\n'))
    .join('\n\n')
}

export function buildPatientContext(input: PatientContextInput): string {
  const clock = readClock(input.timezone)
  let text = ''
  for (const limits of CUTS) {
    text = render(input, clock, limits)
    if (text.length <= MAX_CONTEXT_CHARS) return text
  }
  return text.slice(0, text.lastIndexOf('\n', MAX_CONTEXT_CHARS))
}

/** Dose a citar na resposta de dose esquecida, ou nulo quando não há uma certa. */
export function resolveMissedDose(input: PatientContextInput, message: string): { medicine: string; time: string } | null {
  return findMissedDose(input, readClock(input.timezone), message)
}
