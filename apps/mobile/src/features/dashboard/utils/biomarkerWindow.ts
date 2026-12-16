// biomarkerWindow — janelas 7d · 30d · Tratamento das linhas de glicemia/pressão da Hoje.
// Puro. Mesmos limites da linha de peso (7d = hoje-6, 30d = hoje-29, Tratamento = início do
// tratamento). Cada leitura vira um ponto (dispersão: vários por dia), no dia LOCAL do usuário.

import { formatLocalDate, getUserTime, parseISO, shiftDay } from '@dosiq/core'
import type { WeightWindow } from '@dashboard/utils/treatmentWeek'

/** `frac` = fração do dia local (0 = 00:00), posiciona a leitura dentro do dia no eixo contínuo. */
export type BiomarkerPoint = { day: string; frac: number; t: number; value: number; secondary: number | null }

type Row = { value: number; value_secondary?: number | null; measured_at: string }

/** Leituras válidas em ordem crescente de instante, com o dia local do usuário. */
export function biomarkerPoints(rows: ReadonlyArray<Row> | null | undefined, timezone: string): BiomarkerPoint[] {
  const out: BiomarkerPoint[] = []
  for (const r of rows ?? []) {
    if (!r?.measured_at || !Number.isFinite(r.value)) continue
    const date = parseISO(r.measured_at)
    const t = date.getTime()
    if (!Number.isFinite(t)) continue
    const sec = r.value_secondary != null && Number.isFinite(r.value_secondary) ? r.value_secondary : null
    const local = getUserTime(date, timezone)
    const frac = (local.getHours() * 60 + local.getMinutes()) / 1440
    out.push({ day: formatLocalDate(local), frac, t, value: r.value, secondary: sec })
  }
  return out.sort((a, b) => a.t - b.t)
}

/** Primeiro dia da janela. "Tratamento" sem início conhecido cai na 1ª leitura, depois em 30d. */
export function biomarkerWindowFrom(w: WeightWindow, today: string, treatmentStart: string | null, firstDay: string | null): string {
  if (w === '7d') return shiftDay(today, -6)
  if (w === '30d') return shiftDay(today, -29)
  const start = treatmentStart && treatmentStart <= today ? treatmentStart : null
  return start ?? firstDay ?? shiftDay(today, -29)
}

/** Janela inicial: 30d quando ela tem ao menos 2 leituras; senão Tratamento (histórico antigo aparece). */
export function defaultBiomarkerWindow(points: ReadonlyArray<{ day: string }>, today: string): WeightWindow {
  const from30 = shiftDay(today, -29)
  return points.filter((p) => p.day >= from30 && p.day <= today).length >= 2 ? '30d' : 'treatment'
}

export function pointsInWindow(points: ReadonlyArray<BiomarkerPoint>, from: string, today: string): BiomarkerPoint[] {
  return points.filter((p) => p.day >= from && p.day <= today)
}
