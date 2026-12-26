import { BIOMARKER_TYPE_LABELS } from '../../schemas/biomarkerLogSchema'
import { formatBiomarkerContext } from '../../utils/biomarkerDisplay'
import { parseISO } from '../../utils/dateUtils'
import { formatNumberPtBR, roundForDisplay } from '../../utils/doseUnit'
import { localMoment, lowerFirst, shortDate } from './format'
import { UNAVAILABLE } from './types'
import type { ContextClock, ContextMeasure, PatientContextInput } from './types'

/** Tipos lidos pelo assistente, na ordem em que aparecem. */
export const MEASURE_TYPES = ['peso', 'pressao_arterial', 'glicemia', 'batimentos'] as const

function reading(measure: ContextMeasure, clock: ContextClock): string {
  const second = measure.value_secondary != null ? `/${formatNumberPtBR(measure.value_secondary)}` : ''
  const moment = localMoment(measure.measured_at, clock.timezone)
  const context = formatBiomarkerContext(measure.context)
  return [
    `${formatNumberPtBR(measure.value)}${second} ${measure.unit}`,
    moment && `em ${shortDate(moment.day, clock)}`,
    context && `(${lowerFirst(context)})`,
  ].filter(Boolean).join(' ')
}

/** Diferença pronta e em palavras: o modelo erra conta e troca o sinal. */
function change(from: ContextMeasure, to: ContextMeasure, since: string): string {
  if (from.unit !== to.unit) return ''
  const delta = roundForDisplay(to.value - from.value) ?? 0
  if (delta === 0) return ` (sem mudança ${since})`
  return ` (${delta < 0 ? 'diminuiu' : 'aumentou'} ${formatNumberPtBR(Math.abs(delta))} ${to.unit} ${since})`
}

function weightLine([latest, previous]: ContextMeasure[], first: ContextMeasure | null | undefined, clock: ContextClock): string {
  const parts = [reading(latest, clock)]
  if (previous) parts.push(reading(previous, clock) + change(previous, latest, 'entre as duas'))
  if (first && previous && parseISO(first.measured_at) < parseISO(previous.measured_at)) {
    parts.push(`primeiro registro ${reading(first, clock)}${change(first, latest, 'desde então')}`)
  }
  return parts.join('; ')
}

export function measuresBlock(input: PatientContextInput, clock: ContextClock, hasRoom: boolean): string[] {
  if (input.unavailable?.includes('measures')) return [`MEDIDAS: ${UNAVAILABLE}`]
  const lines = MEASURE_TYPES.flatMap((type) => {
    const latest = (input.measures ?? []).filter((m) => m.type === type).slice(0, 2)
    if (!latest.length) return []
    const text = type === 'peso' ? weightLine(latest, input.firstWeight, clock) : latest.map((m) => reading(m, clock)).join('; ')
    return [`${BIOMARKER_TYPE_LABELS[type]}: ${text}`]
  })
  if (!lines.length) return []
  return hasRoom ? ['MEDIDAS', ...lines] : ['MEDIDAS: fora desta lista por falta de espaço']
}
