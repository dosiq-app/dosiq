// Rótulo da frequência de um tratamento como o card de Tratamentos mostra ("Todos os dias", "Semanal (Qui)").
import { getProtocolDays, frequencyRequiresWeekdays, formatFrequencyLabel } from '@dosiq/core'

/** `freq` do tratamento; dias da semana entre parênteses quando a frequência os exige. */
export function treatmentFrequencyLabel(freq, treatment) {
  const map = {
    'diário': 'Todos os dias',
    'dias_alternados': 'Dias alternados',
    'semanal': 'Semanal',
    'quando_necessário': 'Quando necessário',
    'personalizado': 'Personalizado'
  }
  // 085 C2: `intervalo_dias` vira "A cada 30 dias"; as demais mantêm o texto desta tela.
  const label = formatFrequencyLabel(freq, treatment?.interval_days, map)
  if (frequencyRequiresWeekdays(freq)) {
    const daysSource = getProtocolDays(treatment)
    if (daysSource.length > 0) {
      const WEEKDAY_ABBREVIATIONS = {
        domingo: 'Dom',
        segunda: 'Seg',
        terça: 'Ter',
        quarta: 'Qua',
        quinta: 'Qui',
        sexta: 'Sex',
        sábado: 'Sáb',
      }
      const VISUAL_ORDER = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
      const sorted = [...daysSource].sort(
        (a, b) => VISUAL_ORDER.indexOf(a) - VISUAL_ORDER.indexOf(b)
      )
      const daysText = sorted.map((d) => WEEKDAY_ABBREVIATIONS[d] || d).join(', ')
      return `${label} (${daysText})`
    }
  }
  return label
}
