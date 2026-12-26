import { formatNumberPtBR } from '../../utils/doseUnit'
import { medicineName, shiftDay, shortDate, stockAmount } from './format'
import { UNAVAILABLE } from './types'
import type { ContextClock, ContextStock, PatientContextInput } from './types'

const daysOf = ({ isZero, daysRemaining }: ContextStock) =>
  isZero ? -1 : daysRemaining != null && Number.isFinite(daysRemaining) ? Math.floor(daysRemaining) : Infinity

function stockLine(entry: ContextStock, clock: ContextClock): string {
  const name = medicineName(entry.medicine)
  if (entry.isZero) return `${name}: sem estoque`
  const parts = [stockAmount(entry.total ?? 0, entry.medicine)]
  const days = daysOf(entry)
  if (Number.isFinite(days)) {
    parts.push(days < 1 ? 'menos de 1 dia' : `cerca de ${formatNumberPtBR(days)} ${days === 1 ? 'dia' : 'dias'}`)
    parts.push(`acaba por volta de ${shortDate(shiftDay(clock.today, days), clock)}`)
  }
  return `${name}: ${parts.join(', ')}${entry.isLow ? ' (baixo)' : ''}`
}

/** Do que acaba primeiro ao que tem mais saldo. */
export function stockBlock(input: PatientContextInput, clock: ContextClock, limit: number): string[] {
  if (input.stockTrackingEnabled === false) {
    return ['ESTOQUE: controle de estoque desligado pelo paciente; por isso não há saldo. Liga em Perfil › Configurações']
  }
  if (input.unavailable?.includes('stock')) return [`ESTOQUE: ${UNAVAILABLE}`]
  const archivedIds = new Set((input.medicines ?? []).filter((m) => m.archived_at).map((m) => m.id))
  const entries = (input.stockSummary ?? [])
    .filter(({ medicine }) => !medicine?.archived_at && !(medicine?.id && archivedIds.has(medicine.id)))
    .sort((a, b) => daysOf(a) - daysOf(b) || 0)
  if (!entries.length) return []
  if (limit <= 0) return ['ESTOQUE: fora desta lista por falta de espaço']
  const hidden = entries.length - limit
  const note = hidden === 1 ? 'o que tem mais saldo ficou de fora' : `os ${hidden} com mais saldo ficaram de fora`
  return [`ESTOQUE${hidden > 0 ? ` (lista incompleta: ${note})` : ''}`, ...entries.slice(0, limit).map((e) => stockLine(e, clock))]
}
