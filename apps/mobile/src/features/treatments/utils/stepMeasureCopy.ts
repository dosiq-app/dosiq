// stepMeasureCopy.ts — copy e formatação dos cards de glicemia/pressão no detalhe do tratamento.
// Fora dos componentes (react-refresh) e compartilhada pelo card semanal e pelo card por etapa.

import { formatBiomarkerDisplay, shiftDay, type MeasureSeriesStep, type StepMeasureStats } from '@dosiq/core'
import { formatShortDay } from '@treatments/utils/formatMeasureSeriesA11y'
import type { CardMeasure } from '@treatments/utils/measureCardGate'

export const MEASURE_CARD_COPY: Record<
  CardMeasure,
  { title: string; noun: string; cta: string; all: string; saved: string }
> = {
  glicemia: {
    title: 'GLICEMIA DURANTE O TRATAMENTO',
    noun: 'glicemias',
    cta: 'Registrar glicemia',
    all: 'Ver todas as glicemias',
    saved: 'As glicemias continuam salvas.',
  },
  pressao_arterial: {
    title: 'PRESSÃO DURANTE O TRATAMENTO',
    noun: 'pressões',
    cta: 'Registrar pressão',
    all: 'Ver todas as pressões',
    saved: 'As pressões continuam salvas.',
  },
}

type MeasureStat = NonNullable<StepMeasureStats['stat']>

export const UNIT: Record<CardMeasure, string> = { glicemia: 'mg/dL', pressao_arterial: 'mmHg' }
export const NOUN: Record<CardMeasure, string> = { glicemia: 'glicemia', pressao_arterial: 'pressão' }

export const pluralReadings = (n: number) => `${n} ${n === 1 ? 'medição' : 'medições'}`

export function stepPeriod(s: MeasureSeriesStep): string {
  if (!s.end) return `desde ${formatShortDay(s.start)}`
  return `${formatShortDay(s.start)} – ${formatShortDay(shiftDay(s.end, -1))}`
}

export const fmt = (value: number, unit: string, secondary?: number | null) =>
  formatBiomarkerDisplay({ value, value_secondary: secondary ?? null, unit })

/** Linhas de leitura de uma etapa (texto visível). Vazio = etapa sem medição. */
export function stepReadingLines(measure: CardMeasure, st: StepMeasureStats | undefined): string[] {
  if (!st?.stat) return []
  const unit = UNIT[measure]
  if (measure === 'pressao_arterial') {
    const line = st.secondary
      ? `Mediana ${fmt(st.stat.median, unit, st.secondary.median)}`
      : `Mediana sistólica ${fmt(st.stat.median, unit)}`
    return [`${line} · ${pluralReadings(st.stat.n)}`]
  }
  return st.byContext.map((g) => `${g.label}: mediana ${fmt(g.stat.median, unit)} · ${pluralReadings(g.stat.n)}`)
}

/** Resumo falado da etapa (leitor de tela), sem abreviação nem símbolo. */
export function stepA11yLabel(measure: CardMeasure, s: MeasureSeriesStep, st: StepMeasureStats | undefined): string {
  const head = `Etapa ${s.index}, ${s.dose}${s.current ? ', atual' : ''}`
  const doses = `doses tomadas ${s.taken} de ${s.expected}`
  if (!st?.stat) return `${head}, sem medição, ${doses}`
  const spoken = (m: MeasureStat) => String(m.median).replace('.', ',')
  if (measure === 'pressao_arterial') {
    const value = st.secondary ? `${spoken(st.stat)} por ${spoken(st.secondary)}` : `sistólica ${spoken(st.stat)}`
    return `${head}, pressão mediana ${value}, ${pluralReadings(st.stat.n)}, ${doses}`
  }
  const groups = st.byContext.map((g) => `${g.label} mediana ${spoken(g.stat)}, ${pluralReadings(g.stat.n)}`).join('; ')
  return `${head}, glicemia: ${groups}, ${doses}`
}

