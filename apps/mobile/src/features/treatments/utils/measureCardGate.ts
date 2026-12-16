// measureCardGate — quando o card de glicemia/PA do detalhe desenha o gráfico (spec 100 B · FR-009).
//
// Puro. Conta DIAS LOCAIS distintos com medida em todo o histórico recebido (o chamador decide a janela
// de leitura), independente de quantos pontos por dia: glicemia ≥3 dias, PA ≥2. O teto semanal de
// pedidos de registro é regra do lembrete, não da exibição — histórico antigo suficiente desenha.
// Abaixo do mínimo: estado vazio, nunca card sumido.

import { formatLocalDate, parseISO } from '@dosiq/core'

export type CardMeasure = 'glicemia' | 'pressao_arterial'

export const MEASURE_CARD_MIN_DAYS: Record<CardMeasure, number> = { glicemia: 3, pressao_arterial: 2 }

export function distinctMeasureDays(items: Array<{ measured_at?: string | null }>, now: Date): number {
  const today = formatLocalDate(now)
  const days = new Set<string>()
  for (const item of items ?? []) {
    if (!item?.measured_at) continue
    const day = formatLocalDate(parseISO(item.measured_at))
    if (day <= today) days.add(day)
  }
  return days.size
}

/** Dias que faltam para o gráfico (0 = desenha). */
export function missingDaysForChart(measure: CardMeasure, items: Array<{ measured_at?: string | null }>, now: Date): number {
  return Math.max(0, MEASURE_CARD_MIN_DAYS[measure] - distinctMeasureDays(items, now))
}
