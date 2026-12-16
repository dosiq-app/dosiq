// BiomarkerScatterChart.tsx — dispersão de glicemia/pressão numa janela de dias (from → to).
// Eixo X contínuo por dia (como o gráfico de peso da Hoje), eixo Y = escala "nice" do chartScale.
// PA = 2 séries: sistólica cheia, diastólica vazada — forma diferencia série, nunca qualidade.
// Descritivo (ADR-062): média é número no rodapé, nunca linha; sem faixa, meta ou cor de juízo.

import { useMemo, useState } from 'react'
import { View, Text, StyleSheet, type LayoutChangeEvent } from 'react-native'
import { daysBetween } from '@dosiq/core'
import { buildScale, fmtTick } from '@measures/utils/chartScale'
import { colors, spacing } from '@shared/styles/tokens'
import { formatShortDay } from '@treatments/utils/formatMeasureSeriesA11y'

const CHART_H = 120
const Y_AXIS_W = 34
const POINT_R = 4

type Point = { day: string; frac: number; value: number; secondary: number | null }

const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null)
const fmt1 = (n: number) => fmtTick(Math.round(n * 10) / 10)

export default function BiomarkerScatterChart({ points, from, to, unit, isPa, noun }: {
  points: Point[]
  from: string
  to: string
  unit: string
  isPa: boolean
  /** "glicemia" | "pressão" — leitor de tela. */
  noun: string
}) {
  // States
  const [width, setWidth] = useState(0)
  // Memos
  const values = useMemo(() => points.flatMap((p) => (isPa && p.secondary != null ? [p.value, p.secondary] : [p.value])), [points, isPa])
  const scale = useMemo(() => (values.length ? buildScale(Math.min(...values), Math.max(...values)) : buildScale(NaN, NaN)), [values])

  // Domínio = dias inteiros de `from` 00:00 até o fim de `to`; a hora local espalha as leituras do dia.
  const domain = Math.max(0, daysBetween(from, to)) + 1
  const ySpan = scale.hi - scale.lo || 1
  const xFor = (p: Point) => {
    const d = Math.min(domain, Math.max(0, daysBetween(from, p.day) + p.frac))
    return POINT_R + ((width - 2 * POINT_R) * d) / domain
  }
  const yFor = (v: number) => POINT_R + (CHART_H - 2 * POINT_R) * (1 - (v - scale.lo) / ySpan)

  const sys = points.map((p) => p.value)
  const dia = points.flatMap((p) => (p.secondary != null ? [p.secondary] : []))
  const avg = mean(sys)
  const avgDia = mean(dia)
  const n = points.length
  const nText = `${n} ${n === 1 ? 'medida' : 'medidas'}`
  const a11y = n
    ? `${noun} de ${formatShortDay(from)} a ${formatShortDay(to)}, ${nText}, média ${isPa && avgDia != null ? `${fmt1(avg!)} por ${fmt1(avgDia)}` : fmt1(avg!)} ${unit}`
    : `${noun}: nenhuma medida de ${formatShortDay(from)} a ${formatShortDay(to)}`

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={a11y} testID="biomarker-scatter">
      <View style={styles.row}>
        <View style={[styles.yAxis, { height: CHART_H }]}>
          {scale.ticks.map((t, i) => (
            <Text key={i} style={[styles.yLabel, { top: yFor(t) - 7 }]}>{fmtTick(t)}</Text>
          ))}
        </View>
        <View style={[styles.plot, { height: CHART_H }]} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID="biomarker-scatter-plot">
          {scale.ticks.map((t, i) => (
            <View key={`g${i}`} style={[styles.gridline, { top: yFor(t) }]} />
          ))}
          {width > 0 &&
            points.map((p, i) => (
              <View key={`s${i}`} testID="biomarker-scatter-point" style={[styles.point, { left: xFor(p) - POINT_R, top: yFor(p.value) - POINT_R }]} />
            ))}
          {width > 0 && isPa &&
            points.map((p, i) =>
              p.secondary == null ? null : (
                <View key={`d${i}`} testID="biomarker-scatter-point-secondary" style={[styles.point, styles.pointOpen, { left: xFor(p) - POINT_R, top: yFor(p.secondary) - POINT_R }]} />
              )
            )}
        </View>
      </View>
      <View style={styles.xAxis}>
        <Text style={styles.xLabel}>{formatShortDay(from)}</Text>
        <Text style={styles.xLabel}>{formatShortDay(to)}</Text>
      </View>
      <Text style={styles.footer} testID="biomarker-scatter-footer">
        {n === 0
          ? 'Nenhuma medida neste período.'
          : isPa
            ? `Média ${fmt1(avg!)}${avgDia != null ? ` por ${fmt1(avgDia)}` : ''} ${unit} · ${nText}`
            : `Média ${fmt1(avg!)} ${unit} · ${nText}`}
      </Text>
      {isPa && n > 0 ? (
        <View style={styles.legend}>
          <View style={styles.legendItem}><View style={styles.legendDot} /><Text style={styles.legendText}>sistólica</Text></View>
          <View style={styles.legendItem}><View style={[styles.legendDot, styles.pointOpen]} /><Text style={styles.legendText}>diastólica</Text></View>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  yAxis: { width: Y_AXIS_W, position: 'relative' },
  yLabel: { position: 'absolute', right: spacing[2], fontSize: 10, color: colors.text.muted },
  plot: { flex: 1, position: 'relative' },
  gridline: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: colors.border.light },
  point: { position: 'absolute', width: POINT_R * 2, height: POINT_R * 2, borderRadius: POINT_R, backgroundColor: colors.status.info },
  pointOpen: { backgroundColor: colors.bg.card, borderWidth: 1.5, borderColor: colors.status.info },
  xAxis: { flexDirection: 'row', justifyContent: 'space-between', paddingLeft: Y_AXIS_W, marginTop: spacing[1] },
  xLabel: { fontSize: 10, color: colors.text.muted },
  footer: { fontSize: 13, color: colors.text.secondary, textAlign: 'center', marginTop: spacing[2] },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: spacing[4], marginTop: spacing[1] },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing[1] },
  legendDot: { width: POINT_R * 2, height: POINT_R * 2, borderRadius: POINT_R, backgroundColor: colors.status.info },
  legendText: { fontSize: 12, color: colors.text.secondary },
})
