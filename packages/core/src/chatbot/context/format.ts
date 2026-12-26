import { addDays, formatLocalDate, getUserTime, parseISO, parseLocalDate } from '../../utils/dateUtils'
import {
  activeIngredientParts,
  formatDose,
  formatIntakeDose,
  formatNumberPtBR,
  isLiquidMedicine,
  roundForDisplay,
} from '../../utils/doseUnit'
import type { ContextClock, ContextMedicine } from './types'

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado']
const MAX_NAME = 80
const DAY_MS = 86_400_000
/** Acima disso, dia e mês sozinhos poderiam ser deste ano ou do passado. */
const YEAR_NEEDED_AFTER_DAYS = 330

/** Nome é texto livre de quem cadastrou: uma linha só e tamanho limitado, para não parecer outra seção. */
export function cleanName(value: string | null | undefined): string {
  const text = (value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > MAX_NAME ? `${text.slice(0, MAX_NAME - 1).trimEnd()}…` : text
}

export const medicineName = (medicine: ContextMedicine | null | undefined) =>
  cleanName(medicine?.name) || 'Remédio sem nome'

export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

export const joinPt = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`

/** Dia e hora de um instante no relógio da agenda; nulo quando a data é inválida. */
export function localMoment(iso: string, timezone: string): { day: string; time: string } | null {
  const instant = parseISO(iso)
  if (Number.isNaN(instant.getTime())) return null
  const local = getUserTime(instant, timezone)
  const pad = (n: number) => String(n).padStart(2, '0')
  return { day: formatLocalDate(local), time: `${pad(local.getHours())}:${pad(local.getMinutes())}` }
}

/** Dias de calendário de `from` até `to`. */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / DAY_MS)
}

export const shiftDay = (day: string, delta: number) => formatLocalDate(addDays(parseLocalDate(day), delta))

export function shortDate(day: string, clock: ContextClock): string {
  const [year, month, date] = day.split('-')
  const withYear = Math.abs(daysBetween(day, clock.today)) > YEAR_NEEDED_AFTER_DAYS
  return withYear ? `${date}/${month}/${year}` : `${date}/${month}`
}

export const weekdayOf = (day: string) => WEEKDAYS[parseLocalDate(day).getDay()]

export const dateWithWeekday = (day: string, clock: ContextClock) => `${weekdayOf(day)}, ${shortDate(day, clock)}`

export function daysAgo(day: string, clock: ContextClock): string {
  const days = daysBetween(day, clock.today)
  if (days <= 0) return 'hoje'
  if (days === 1) return 'ontem'
  return `há ${formatNumberPtBR(days)} dias`
}

const UNIT_NAMES: Record<string, [string, string]> = {
  comprimido: ['comprimido', 'comprimidos'],
  capsula: ['cápsula', 'cápsulas'],
}

function countUnits(quantity: number, medicine: ContextMedicine | null | undefined): string {
  const [one, many] = UNIT_NAMES[medicine?.presentation ?? ''] ?? ['unidade', 'unidades']
  return `${formatNumberPtBR(quantity)} ${quantity <= 1 ? one : many}`
}

export interface DoseText {
  /** "2 comprimidos", "5 mg", "20 UI". Vazio quando a quantidade não é conhecida. */
  amount: string
  /** Massa do sólido: "1.000 mg". */
  mass: string
}

export function describeDose(
  quantity: number | string | null | undefined,
  intakeUnit: string | null | undefined,
  medicine: ContextMedicine | null | undefined
): DoseText {
  const value = roundForDisplay(quantity, 3)
  if (value === null || value <= 0) return { amount: '', mass: '' }
  if (isLiquidMedicine(medicine)) {
    // Volume equivalente fica de fora: a pessoa mede na unidade em que cadastrou.
    const amount = intakeUnit ? formatDose(value, intakeUnit) : formatIntakeDose(value, null, medicine)
    return { amount, mass: '' }
  }
  if (medicine?.presentation === 'injetavel') return { amount: formatIntakeDose(value, intakeUnit, medicine), mass: '' }
  const mass = activeIngredientParts(value, medicine?.dosage_per_pill, medicine?.dosage_unit)
  return { amount: countUnits(value, medicine), mass: mass ? `${mass.value} ${mass.unit}`.trim() : '' }
}

export const fullDose = ({ amount, mass }: DoseText) => (amount && mass ? `${amount} (${mass})` : amount)

export function stockAmount(quantity: number, medicine: ContextMedicine | null | undefined): string {
  const value = roundForDisplay(quantity) ?? 0
  return isLiquidMedicine(medicine) ? formatDose(value, 'ml') : countUnits(value, medicine)
}
