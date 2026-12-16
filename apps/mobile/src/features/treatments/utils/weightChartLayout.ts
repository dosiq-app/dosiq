// weightChartLayout.ts — medidas do gráfico de peso por etapa (spec 069 Bb · FR-013 · DESIGN §3.2).
// Fora do componente para o skeleton do card (B-4) reproduzir a geometria do B-0 (react-refresh).

import { daysBetween, type DoseParts, type MeasureSeriesStep } from '@dosiq/core'

export const WEIGHT_CHART_H = 180
/** Abaixo disto o rótulo da faixa vira só o número; abaixo de BAND_HIDE_PX some (DESIGN §3.2). */
export const BAND_SHORT_PX = 58
export const BAND_HIDE_PX = 24

/** "2,5 mg" → "2,5" (a unidade vai no subtítulo quando algum rótulo encurta). */
export function shortDoseLabel(dose: string): string {
  return dose.split(' ')[0]
}

/** Chave do "Ver por etapa" aberto/fechado, por conta (FR-020 — troca de conta não herda). */
export const stepsStorageKey = (userId: string) => `measureSeriesSteps:${userId}:peso`

export interface StepBand {
  key: number
  left: number
  width: number
  dose: string
  doseShort: DoseParts | null
  /** `null` = faixa estreita demais para rótulo. */
  label: string | null
}

export interface StepChartGeometry {
  domainFrom: string
  /** Posição X (0..width) de um dia local, limitada ao domínio. */
  xFor: (day: string) => number
  bands: StepBand[]
  xLabels: { day: string; x: number }[]
  /** Unidade única das faixas encurtadas (legenda "Dose em …"); `null` se nenhuma ou várias. */
  shortUnit: string | null
}

const X_LABEL_MIN_GAP = 44

/**
 * Geometria do eixo de tempo com uma faixa NEUTRA por etapa (o degrau é contexto, não dado).
 * Fonte única dos gráficos por etapa (peso e demais medidas).
 */
export function stepChartGeometry({
  steps,
  firstDay,
  today,
  showBands,
  width,
}: {
  steps: MeasureSeriesStep[]
  firstDay: string | null
  today: string
  showBands: boolean
  width: number
}): StepChartGeometry {
  const candidates = [steps[0]?.start, firstDay].filter(Boolean) as string[]
  const domainFrom = candidates.sort()[0] ?? today
  const spanDays = Math.max(1, daysBetween(domainFrom, today))
  const xFor = (day: string) => (width * Math.min(spanDays, Math.max(0, daysBetween(domainFrom, day)))) / spanDays

  let bands: StepBand[] = []
  if (showBands && width > 0) {
    const raw = steps.map((s) => {
      const left = xFor(s.start)
      const right = s.end ? xFor(s.end) : width
      return { key: s.index, left, width: Math.max(0, right - left), dose: s.dose, doseShort: s.doseShort ?? null }
    })
    const anyShort = raw.some((b) => b.width < BAND_SHORT_PX)
    // Curto = o que a titulação muda (massa do ativo, do core); sem a forma estruturada, corta o texto.
    bands = raw.map((b) => ({
      ...b,
      label: b.width < BAND_HIDE_PX ? null : anyShort ? (b.doseShort?.value ?? shortDoseLabel(b.dose)) : b.dose,
    }))
  }

  const xLabels: { day: string; x: number }[] = []
  if (width > 0) {
    const days = [...(showBands ? steps.map((s) => s.start) : [domainFrom]), today]
    for (const day of days) {
      const x = xFor(day)
      const last = xLabels[xLabels.length - 1]
      if (last && x - last.x < X_LABEL_MIN_GAP) {
        if (day === today) xLabels[xLabels.length - 1] = { day, x } // hoje sempre aparece
        continue
      }
      xLabels.push({ day, x })
    }
  }

  // Rótulo encurtado ⇒ a unidade sai da faixa e vai para uma legenda. Unidades diferentes ⇒ sem
  // legenda (não inventa uma unidade comum que não existe).
  const units = new Set(
    bands.filter((b) => b.label && b.label !== b.dose).map((b) => b.doseShort?.unit ?? b.dose.split(' ')[1] ?? '')
  )
  const shortUnit = units.size === 1 ? [...units][0] || null : null

  return { domainFrom, xFor, bands, xLabels, shortUnit }
}
