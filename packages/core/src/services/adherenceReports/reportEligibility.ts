/**
 * Elegibilidade dos relatórios de adesão pela CADÊNCIA EM DIAS dos tratamentos ativos.
 *
 * Só a cadência decide (sem atalho de classe terapêutica): um GLP-1 de dose diária é tratamento
 * diário. Frequência sem cadência conhecida (PRN, alternado, personalizado, intervalo sem dias)
 * conta como curta — na dúvida o relatório sai, e o gatilho de dado (dose sem registro, dose
 * prevista) decide se há o que dizer.
 */
import { weeklyCadenceDays } from '../../utils/doseCadence'

export interface EligibilityProtocol {
  frequency?: string | null
  interval_days?: number | null
  weekdays?: ReadonlyArray<unknown> | null
}

/** Diário e semanal: algum tratamento com cadência abaixo disto. */
export const SHORT_CADENCE_DAYS = 7
/** Mensal: algum tratamento com cadência abaixo disto. */
export const MONTHLY_CADENCE_DAYS = 15

/** Cadência em dias; desconhecida ⇒ 1 (curta). Semanal com 2+ dias da semana ⇒ 1. */
export function cadenceDays(protocol: EligibilityProtocol | null | undefined): number {
  if (!protocol) return 1
  if (protocol.frequency === 'semanal' && Array.isArray(protocol.weekdays) && protocol.weekdays.length > 1) return 1
  const weekly = weeklyCadenceDays(protocol)
  if (weekly !== null) return weekly
  if (protocol.frequency === 'intervalo_dias' && typeof protocol.interval_days === 'number' && protocol.interval_days > 0) {
    return protocol.interval_days
  }
  return 1
}

export interface ReportEligibility {
  daily: boolean
  weekly: boolean
  monthly: boolean
}

export function reportEligibility(protocols: ReadonlyArray<EligibilityProtocol>): ReportEligibility {
  if (protocols.length === 0) return { daily: false, weekly: false, monthly: false }
  const shortest = Math.min(...protocols.map(cadenceDays))
  return {
    daily: shortest < SHORT_CADENCE_DAYS,
    weekly: shortest < SHORT_CADENCE_DAYS,
    monthly: shortest < MONTHLY_CADENCE_DAYS,
  }
}
