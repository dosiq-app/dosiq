// Resumo do tratamento na folha "já tomou?": nome · dose · frequência (a dose já diz qual é; cabe numa linha).
// Mesmos formatadores do card de Tratamentos — o texto é o que a pessoa já viu ali.
import { formatScreenIntakeDose } from '@shared/hooks/usePenDevice'
import { treatmentFrequencyLabel } from '@treatments/utils/treatmentFrequencyLabel'
import type { AskTakenTodayArgs } from './takenTodayContext'

export function treatmentSummary({ protocol, medicine }: Pick<AskTakenTodayArgs, 'protocol' | 'medicine'>): string {
  const qty = protocol?.dosage_per_intake
  const dose = qty != null && qty !== '' ? formatScreenIntakeDose(qty, protocol?.intake_unit, medicine as never) : ''
  const frequency = protocol?.frequency ? treatmentFrequencyLabel(protocol.frequency, protocol) : ''
  return [medicine?.name, dose, frequency].filter(Boolean).join(' · ')
}
