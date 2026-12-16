// MeasureStepChart.tsx — leituras de glicemia ou pressão sobre faixas por etapa da escada.
//
// Dispersão em UMA cor, sem linha entre pontos. Glicemia: a forma do marcador diz o momento
// (mesma legenda do PDF, `glucoseMarkerKind`). Pressão: sistólica cheia, diastólica vazada e um
// traço neutro (cinza, tracejado, sem rótulo) na mediana de cada componente por etapa (ADR-127);
// o traço nunca liga etapas. Sem faixa-alvo, cor por valor ou meta (ADR-062).
// View/StyleSheet puro, sem dep nativa.

import { useMemo, useState } from 'react'
import { View, Text, StyleSheet, type LayoutChangeEvent } from 'react-native'
import {
  GLUCOSE_MARKER_LEGEND,
  glucoseMarkerKind,
  type GlucoseMarkerKind,
  type StepReadings,
  type TreatmentMeasureSeries,
} from '@dosiq/core'
import { buildScale, fmtTick } from '@measures/utils/chartScale'
import { colors, spacing } from '@shared/styles/tokens'
import { formatShortDay } from '@treatments/utils/formatMeasureSeriesA11y'
import { WEIGHT_CHART_H, stepChartGeometry } from '@treatments/utils/weightChartLayout'
import type { CardMeasure } from '@treatments/utils/measureCardGate'

const Y_AXIS_W = 34
const R = 4
const CHART_H = WEIGHT_CHART_H

const A11Y_NOUN: Record<CardMeasure, string> = {
  glicemia: 'glicemia',
  pressao_arterial: 'pressão arterial',
}

export interface MeasureStepChartProps {
  measure: CardMeasure
  series: TreatmentMeasureSeries
  readings: StepReadings
  today: string
  /** Sem escada: sem faixas por etapa; a mediana vale para o tratamento inteiro. */
  showBands?: boolean
}

function Marker({ kind, x, y, testID }: { kind: GlucoseMarkerKind; x: number; y: number; testID?: string }) {
  if (kind === 'tri') {
    return (
      <Text testID={testID} style={[styles.tri, { left: x - R - 1, top: y - R - 3 }]} accessible={false}>
        ▲
      </Text>
    )
  }
  const shape = kind === 'fill' ? styles.dotFill : kind === 'open' ? styles.dotOpen : styles.square
  return <View testID={testID} style={[styles.marker, shape, { left: x - R, top: y - R }]} />
}

const DASH_W = 4
const DASH_H = 1.5
const DASH_GAP = 3

// Tracejado por segmentos: borderStyle 'dashed' com borda de um lado só sai sólido no Android.
function DashedLine({ width, left, top, testID }: { width: number; left?: number; top?: number; testID?: string }) {
  const n = Math.max(1, Math.ceil(width / (DASH_W + DASH_GAP)))
  const pos = left != null && top != null ? { position: 'absolute' as const, left, top } : null
  return (
    <View testID={testID} style={[styles.dashRow, { width }, pos]}>
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={styles.dash} />
      ))}
    </View>
  )
}

export default function MeasureStepChart({ measure, series, readings, today, showBands = true }: MeasureStepChartProps) {
  // States
  const [width, setWidth] = useState(0)

  // Memos
  const isPa = measure === 'pressao_arterial'
  const firstDay = readings.points[0]?.day ?? null
  const geo = useMemo(
    () => stepChartGeometry({ steps: series.steps, firstDay, today, showBands, width }),
    [series, firstDay, today, showBands, width]
  )
  const scale = useMemo(() => {
    const values = readings.points.flatMap((p) => (isPa && p.secondary != null ? [p.value, p.secondary] : [p.value]))
    return buildScale(values.length ? Math.min(...values) : NaN, values.length ? Math.max(...values) : NaN)
  }, [readings, isPa])
  const medians = useMemo(() => {
    if (!isPa) return []
    return series.steps.flatMap((s, i) => {
      const st = readings.steps[i]
      if (!st) return []
      const left = geo.xFor(s.start)
      const right = s.end ? geo.xFor(s.end) : width
      return [st.stat?.median, st.secondary?.median]
        .filter((m): m is number => m != null)
        .map((m, k) => ({ key: `${s.index}-${k}`, left, width: Math.max(0, right - left), value: m }))
    })
  }, [isPa, series, readings, geo, width])

  const ySpan = scale.hi - scale.lo || 1
  const pointX = (day: string) => R + (geo.xFor(day) * Math.max(0, width - 2 * R)) / (width || 1)
  const yFor = (v: number) => R + (CHART_H - 2 * R) * (1 - (v - scale.lo) / ySpan)

  const n = readings.points.length
  const a11yLabel = `Gráfico de ${A11Y_NOUN[measure]}${showBands ? ' por etapa' : ''}: ${n} ${n === 1 ? 'medição' : 'medições'}${
    n ? ` de ${formatShortDay(readings.points[0].day)} a ${formatShortDay(readings.points[n - 1].day)}` : ''
  }${showBands ? `, ${series.steps.length} ${series.steps.length === 1 ? 'etapa' : 'etapas'}` : ''}.`

  // Handlers
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={a11yLabel} testID="measure-step-chart">
      <View style={styles.chartRow}>
        <View style={[styles.yAxis, { height: CHART_H }]}>
          {scale.ticks.map((t, i) => (
            <Text key={i} style={[styles.yLabel, { top: yFor(t) - 7 }]}>{fmtTick(t)}</Text>
          ))}
        </View>
        <View style={[styles.plot, { height: CHART_H }]} onLayout={onLayout} testID="measure-plot">
          {geo.bands.map((b, i) => (
            <View
              key={b.key}
              testID="measure-step-band"
              style={[styles.band, { left: b.left, width: b.width }, i % 2 === 0 ? styles.bandA : styles.bandB]}
            >
              {b.label ? <Text style={styles.bandLabel} numberOfLines={1}>{b.label}</Text> : null}
            </View>
          ))}
          {scale.ticks.map((t, i) => (
            <View key={`g${i}`} style={[styles.gridline, { top: yFor(t) }]} />
          ))}
          {width > 0 &&
            medians.map((m) => (
              <DashedLine key={m.key} testID="measure-median" left={m.left} width={m.width} top={yFor(m.value) - DASH_H / 2} />
            ))}
          {width > 0 &&
            readings.points.flatMap((p, i) => {
              const x = pointX(p.day)
              if (isPa) {
                const out = [<Marker key={`s${i}`} kind="fill" x={x} y={yFor(p.value)} testID="measure-point" />]
                if (p.secondary != null) out.push(<Marker key={`d${i}`} kind="open" x={x} y={yFor(p.secondary)} testID="measure-point-secondary" />)
                return out
              }
              return [<Marker key={`g${i}`} kind={glucoseMarkerKind(p.context)} x={x} y={yFor(p.value)} testID="measure-point" />]
            })}
        </View>
      </View>
      <View style={styles.xAxis}>
        {geo.xLabels.map((l) => (
          <Text key={l.day} style={[styles.xLabel, { left: Y_AXIS_W + l.x - 22 }]}>{formatShortDay(l.day)}</Text>
        ))}
      </View>
      {geo.shortUnit ? <Text style={styles.unitNote}>Dose em {geo.shortUnit}</Text> : null}
      <View style={styles.legend} testID="measure-legend">
        {isPa ? (
          <>
            <LegendItem kind="fill" label="sistólica" />
            <LegendItem kind="open" label="diastólica" />
            <View style={styles.legendItem}>
              <DashedLine width={14} />
              <Text style={styles.legendText}>{showBands ? 'mediana da etapa' : 'mediana do tratamento'}</Text>
            </View>
          </>
        ) : (
          GLUCOSE_MARKER_LEGEND.map(([kind, label]) => <LegendItem key={kind} kind={kind} label={label} />)
        )}
      </View>
    </View>
  )
}

function LegendItem({ kind, label }: { kind: GlucoseMarkerKind; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={styles.legendMarker}>
        <Marker kind={kind} x={R} y={R} />
      </View>
      <Text style={styles.legendText}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  chartRow: { flexDirection: 'row' },
  yAxis: { width: Y_AXIS_W, position: 'relative' },
  yLabel: { position: 'absolute', right: spacing[2], fontSize: 11, color: colors.text.muted },
  plot: { flex: 1, position: 'relative', overflow: 'hidden' },
  band: { position: 'absolute', top: 0, bottom: 0, paddingTop: 4, alignItems: 'center' },
  bandA: { backgroundColor: colors.bg.screen },
  bandB: { backgroundColor: colors.bg.card },
  bandLabel: { fontSize: 11, fontWeight: '600', color: colors.text.secondary, paddingHorizontal: 2 },
  gridline: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: colors.border.light },
  dashRow: { height: DASH_H, flexDirection: 'row', overflow: 'hidden', gap: DASH_GAP },
  dash: { width: DASH_W, height: DASH_H, borderRadius: 1, backgroundColor: colors.text.muted },
  marker: { position: 'absolute', width: R * 2, height: R * 2 },
  dotFill: { borderRadius: R, backgroundColor: colors.status.info, opacity: 0.85 },
  dotOpen: { borderRadius: R, borderWidth: 1.5, borderColor: colors.status.info, backgroundColor: colors.bg.card },
  square: { borderWidth: 1.5, borderColor: colors.status.info },
  tri: { position: 'absolute', width: R * 2 + 2, fontSize: 10, lineHeight: 12, textAlign: 'center', color: colors.status.info },
  xAxis: { height: 18, marginTop: spacing[2], position: 'relative' },
  xLabel: { position: 'absolute', width: 44, textAlign: 'center', fontSize: 11, color: colors.text.muted },
  unitNote: { fontSize: 11, color: colors.text.muted, marginTop: spacing[1] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing[3], marginTop: spacing[2] },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing[1] },
  legendMarker: { width: R * 2, height: R * 2, position: 'relative' },
  legendText: { fontSize: 11, color: colors.text.secondary },
})
