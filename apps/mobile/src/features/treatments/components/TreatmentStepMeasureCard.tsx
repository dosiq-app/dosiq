// TreatmentStepMeasureCard.tsx — glicemia ou pressão por etapa da escada, no detalhe do tratamento.
//
// Mesma ponte do PDF (`buildProtocolMeasureSeries` via treatmentMeasureService): o app não calcula
// estatística, só mostra a do core. Sem escada: mesmo gráfico, sem faixas nem lista de etapas.
// Não elegível (a ponte não devolve série) ⇒ o card semanal de sempre.
// Erro de leitura ⇒ estado de erro, nunca o card semanal no lugar (esconder o erro mentiria).
// Descritivo (ADR-062): mediana, mínimo e máximo sem cor, meta ou juízo.
// "Registrar" (só nos estados vazio/1 medição, como o card de peso) grava por `measuresRepo.create`
// com entry_point — nunca o repo cru.

import { useCallback, useState } from 'react'
import { View, Text, Pressable, StyleSheet } from 'react-native'
// TODO(040-strict): named imports do lucide-react-native batem em TS2305 sob nodenext
import * as LucideIcons from 'lucide-react-native'
const { Ruler, AlertCircle, ChevronRight, ChevronDown, ChevronUp } = LucideIcons as any
import SectionCard from '@shared/components/ui/SectionCard'
import MeasureLogSheet from '@measures/components/MeasureLogSheet'
import { measuresRepo } from '@measures/services/measuresRepo'
import { logEvent } from '@platform/analytics/productAnalytics'
import { EVENTS, SURFACES, ENTRY_POINTS } from '@platform/analytics/analyticsEvents'
import { navigateCrossTab } from '@navigation/navigateCrossTab'
import { ROUTES } from '@navigation/routes'
import { selectionTap } from '@shared/utils/haptics'
import { colors, spacing, borderRadius } from '@shared/styles/tokens'
import { useTreatmentMeasureSeries } from '@treatments/hooks/useTreatmentMeasureSeries'
import type { TreatmentMeasureProtocol, TreatmentMeasureResult } from '@treatments/services/treatmentMeasureService'
import TreatmentMeasureCard from '@treatments/components/TreatmentMeasureCard'
import MeasureStepChart from '@treatments/components/MeasureStepChart'
import { formatShortDay } from '@treatments/utils/formatMeasureSeriesA11y'
import { WEIGHT_CHART_H } from '@treatments/utils/weightChartLayout'
import type { CardMeasure } from '@treatments/utils/measureCardGate'
import {
  MEASURE_CARD_COPY,
  NOUN,
  UNIT,
  fmt,
  pluralReadings,
  stepA11yLabel,
  stepPeriod,
  stepReadingLines,
} from '@treatments/utils/stepMeasureCopy'

function StepsList({ measure, data }: { measure: CardMeasure; data: TreatmentMeasureResult }) {
  return (
    <>
      {data.series.steps.map((s, i) => {
        const st = data.readings.steps[i]
        const lines = stepReadingLines(measure, st)
        return (
          <View key={s.index} style={styles.stepRow} testID="step-measure-row" accessible accessibilityLabel={stepA11yLabel(measure, s, st)}>
            <View style={styles.stepHead}>
              <Text style={styles.stepTitle}>
                Etapa {s.index} · {s.dose}
                {s.current ? ' · atual' : ''}
              </Text>
              <Text style={styles.stepPeriod}>{stepPeriod(s)}</Text>
            </View>
            {lines.length ? (
              lines.map((l) => (
                <Text key={l} style={styles.stepLine}>{l}</Text>
              ))
            ) : (
              <Text style={styles.stepLine}>Sem medição</Text>
            )}
            <Text style={styles.stepLine}>
              Doses tomadas: {s.taken} de {s.expected}
            </Text>
          </View>
        )
      })}
    </>
  )
}

function StepsAccordion({ measure, data, expanded, onToggle }: { measure: CardMeasure; data: TreatmentMeasureResult; expanded: boolean; onToggle: () => void }) {
  return (
    <>
      <Pressable onPress={onToggle} style={styles.toggle} accessibilityRole="button" accessibilityState={{ expanded }} testID="step-measure-toggle">
        <Text style={styles.toggleText}>Ver por etapa ({data.series.steps.length})</Text>
        {expanded ? <ChevronUp size={18} color={colors.text.secondary} /> : <ChevronDown size={18} color={colors.text.secondary} />}
      </Pressable>
      {expanded ? <StepsList measure={measure} data={data} /> : null}
    </>
  )
}

function emptyCopy(measure: CardMeasure, data: TreatmentMeasureResult) {
  const p = data.readings.points[0]
  const noun = NOUN[measure]
  if (data.state === 'single' && p) {
    return {
      title: `${fmt(p.value, UNIT[measure], measure === 'pressao_arterial' ? p.secondary : null)} · ${formatShortDay(p.day)}`,
      body: `Só 1 medição de ${noun} até agora. Com mais uma, o gráfico aparece.`,
    }
  }
  return { title: `Nenhuma medição de ${noun} registrada`, body: `Registre a ${noun} para acompanhar durante o tratamento.` }
}

export default function TreatmentStepMeasureCard({ protocol, measure }: { protocol: TreatmentMeasureProtocol; measure: CardMeasure }) {
  // States
  const { data, loading, error, refreshAfterSave, retry } = useTreatmentMeasureSeries(protocol, measure)
  const [logOpen, setLogOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)

  // Handlers
  const openLog = useCallback(() => {
    selectionTap()
    setLogOpen(true)
  }, [])

  const handleSaved = useCallback(
    async (payload: any) => {
      const created = await measuresRepo.create(payload, { entry_point: ENTRY_POINTS.MEASURE_SERIES })
      refreshAfterSave()
      return created
    },
    [refreshAfterSave]
  )

  const toggleSteps = useCallback(() => {
    selectionTap()
    const next = !expanded
    setExpanded(next)
    void logEvent(EVENTS.MEASURE_SERIES_STEPS_TOGGLED, { expanded: next, treatment_id: protocol.id, surface: SURFACES.MOBILE })
  }, [expanded, protocol.id])

  const goToAll = useCallback(() => {
    selectionTap()
    navigateCrossTab(ROUTES.PROFILE, ROUTES.MEASURES, { type: measure })
  }, [measure])

  const copy = MEASURE_CARD_COPY[measure]

  if (error) {
    return (
      <SectionCard title={copy.title}>
        <View style={[styles.state, styles.stateError]} testID="step-measure-error">
          <AlertCircle size={20} color={colors.status.error} strokeWidth={2} />
          <View style={styles.stateText}>
            <Text style={[styles.stateTitle, styles.errorText]}>Não deu para carregar</Text>
            <Text style={[styles.stateBody, styles.errorText]}>
              {error === 'network' ? 'Verifique a internet.' : 'Tente de novo.'} {copy.saved}
            </Text>
          </View>
        </View>
        <Pressable onPress={retry} style={[styles.btn, styles.btnSecondary]} accessibilityRole="button" disabled={loading}>
          <Text style={styles.btnSecondaryText}>Tentar de novo</Text>
        </Pressable>
      </SectionCard>
    )
  }

  if (!data) {
    if (!loading) return <TreatmentMeasureCard key={measure} measure={measure} />
    return (
      <SectionCard title={copy.title}>
        <View testID="step-measure-skeleton" accessibilityLabel={`Carregando ${NOUN[measure]} durante o tratamento`}>
          <View style={[styles.skelLine, styles.skelWide]} />
          <View style={styles.skelBlock} />
          <View style={[styles.skelLine, styles.skelNarrow]} />
        </View>
      </SectionCard>
    )
  }

  const sheet = <MeasureLogSheet open={logOpen} onClose={() => setLogOpen(false)} onSaved={handleSaved} lockedType={measure} />
  const register = (
    <Pressable onPress={openLog} style={[styles.btn, styles.btnPrimary]} accessibilityRole="button">
      <Text style={styles.btnPrimaryText}>{copy.cta}</Text>
    </Pressable>
  )

  if (data.state !== 'chart') {
    const empty = emptyCopy(measure, data)
    return (
      <SectionCard title={copy.title}>
        <View style={[styles.state, styles.stateEmpty]} testID={`step-measure-${data.state}`}>
          <Ruler size={20} color={colors.status.info} strokeWidth={2} />
          <View style={styles.stateText}>
            <Text style={styles.stateTitle}>{empty.title}</Text>
            <Text style={styles.stateBody}>{empty.body}</Text>
          </View>
        </View>
        {register}
        {data.hasLadder ? <StepsAccordion measure={measure} data={data} expanded={expanded} onToggle={toggleSteps} /> : null}
        {sheet}
      </SectionCard>
    )
  }

  const pts = data.readings.points
  return (
    <SectionCard title={copy.title}>
      <Text style={styles.subtitle} testID="step-measure-chart">
        {pluralReadings(pts.length)} · {formatShortDay(pts[0].day)} a {formatShortDay(pts[pts.length - 1].day)} · {UNIT[measure]}
      </Text>
      <MeasureStepChart measure={measure} series={data.series} readings={data.readings} today={data.today} showBands={data.hasLadder} />
      {data.hasLadder ? <StepsAccordion measure={measure} data={data} expanded={expanded} onToggle={toggleSteps} /> : null}
      <Pressable onPress={goToAll} style={styles.link} accessibilityRole="link">
        <Text style={styles.linkText}>{copy.all}</Text>
        <ChevronRight size={16} color={colors.status.info} />
      </Pressable>
    </SectionCard>
  )
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 13, color: colors.text.secondary, marginBottom: spacing[3] },
  state: { flexDirection: 'row', gap: spacing[3], padding: spacing[3], borderRadius: borderRadius.md },
  stateEmpty: { backgroundColor: colors.status.infoLight },
  stateError: { backgroundColor: colors.status.errorLight },
  stateText: { flex: 1 },
  stateTitle: { fontSize: 15, fontWeight: '700', color: colors.text.primary },
  stateBody: { fontSize: 14, color: colors.text.secondary, marginTop: 2 },
  errorText: { color: colors.status.error },
  btn: { minHeight: 48, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center', marginTop: spacing[3] },
  btnPrimary: { backgroundColor: colors.status.info },
  btnPrimaryText: { fontSize: 15, fontWeight: '700', color: colors.bg.card },
  btnSecondary: { borderWidth: 1, borderColor: colors.status.info },
  btnSecondaryText: { fontSize: 15, fontWeight: '700', color: colors.status.info },
  stepRow: { paddingVertical: spacing[2], borderTopWidth: 1, borderTopColor: colors.border.light, marginTop: spacing[2] },
  stepHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing[2] },
  stepTitle: { fontSize: 14, fontWeight: '600', color: colors.text.primary },
  stepPeriod: { fontSize: 13, color: colors.text.muted },
  stepLine: { fontSize: 13, color: colors.text.secondary, marginTop: 2 },
  toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing[3] },
  toggleText: { fontSize: 14, fontWeight: '600', color: colors.text.primary },
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing[1], marginTop: spacing[2] },
  linkText: { fontSize: 14, fontWeight: '600', color: colors.status.info },
  skelLine: { height: 12, borderRadius: 6, backgroundColor: colors.border.light, marginVertical: spacing[2] },
  skelWide: { width: '60%' },
  skelNarrow: { width: '40%' },
  skelBlock: { height: WEIGHT_CHART_H, borderRadius: borderRadius.md, backgroundColor: colors.border.light },
})
