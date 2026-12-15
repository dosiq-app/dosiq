/**
 * Rótulos do fuso junto do horário de dose. `city` só vem preenchido quando o fuso do aparelho e o
 * da agenda divergem no instante atual; com fusos iguais nada é dito (o horário basta).
 */

export type DoseTimezoneCaptionVariant = 'single' | 'list'

/** "08:30" → "8 horas e 30 minutos[, horário de {city}]" para leitor de tela. */
export function doseTimeA11yLabel(time: string | null | undefined, city: string | null): string {
  if (!time) return ''
  const match = /^(\d{1,2}):(\d{2})$/.exec(time)
  if (!match) return time
  const h = Number(match[1])
  const m = Number(match[2])
  const hours = `${h} ${h === 1 ? 'hora' : 'horas'}`
  const minutes = m === 0 ? '' : ` e ${m} ${m === 1 ? 'minuto' : 'minutos'}`
  const zone = city ? `, horário de ${city}` : ''
  return `${hours}${minutes}${zone}`
}

/** Legenda visível: sob o horário nos cartões únicos, uma vez no cabeçalho das listas. */
export function doseTimezoneCaption(city: string | null, variant: DoseTimezoneCaptionVariant): string | null {
  if (!city) return null
  return variant === 'list' ? `Horários de ${city}` : `horário de ${city}`
}
