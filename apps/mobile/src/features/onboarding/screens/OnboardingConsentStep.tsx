// OnboardingConsentStep — S1 do fim do onboarding (spec 096 B3, T040b; artboards `dq2a`/`save`/
// `save-err`/`empty`).
//
// Único ponto que GRAVA o setup, e só depois do consentimento A (guarda 6, PO-UX-2). Ordem:
//   grant A (+ Termos/Política do rodapé do cadastro) ⇒ grant B se marcada (falha não bloqueia: aviso)
//   ⇒ escritas do setup ⇒ permissão de push (intenção do passo de tratamento) ⇒ saldo (opção 2) ou app.
// Variante `empty` ("Pular" em S2–S4): mesmas caixas, sem resumo; conclui sem escrever remédio.
// CTA nunca cinza (D-8): sem A, foco na caixa + `alert`. B nunca é condição (guarda 4).
// "Agora não" ⇒ S2 (OnboardingRefuseSheet).
// 125 (AC1.1/AC1.1b): vinda do "Terminar depois" (`step` presente) — `medicine_only` grava só o remédio,
// `full` grava remédio + tratamento em dose-only; 3 saídas: Salvar e terminar depois · Continuar o cadastro
// (volta) · Sair sem salvar (vira o skip, variante sem dado).

import { useCallback, useMemo, useState } from 'react'
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation, useRoute } from '@react-navigation/native'
import FormActions from '@shared/components/form/FormActions'
import { useToast } from '@shared/components/feedback/Toast'
import { useStockTracking } from '@shared/hooks/useStockTracking'
import { useConsentGate } from '@platform/consent/useConsentGate'
import { enablePushAtIntent } from '@platform/notifications/pushPermission'
import { PERMISSION_ENTRY_POINTS, EVENTS, SURFACES } from '@platform/analytics/analyticsEvents'
import { logEvent } from '@platform/analytics/productAnalytics'
import { supabase } from '@platform/supabase/nativeSupabaseClient'
import { endSession } from '@platform/session/endSession'
import { ROUTES } from '@navigation/routes'
import ConsentBox, { type ConsentBoxVariant } from '@features/consent/components/ConsentBox'
import ConsentDetailsSheet from '@features/consent/components/ConsentDetailsSheet'
import OnboardingHeader from '@features/onboarding/components/OnboardingHeader'
import OnboardingRefuseSheet from '@features/onboarding/components/OnboardingRefuseSheet'
import { formatConcentration } from '@dosiq/core'
import { withNormalizedConcentration } from '@medications/utils/medicineDraftValues'
import { useOnboarding } from '../OnboardingContext'
import { timed } from '@features/onboarding/hooks/useOnboardingSetupWrites'
import { ONBOARDING_CONSENT_COPY as COPY } from '../onboardingConsentCopy'
import { colors, spacing, borderRadius, typography } from '@shared/styles/tokens'
import { useTakenToday } from '@treatments/takenToday/takenTodayContext'

function summaryLines(medicine, treatment): { name: string; detail: string | null } | null {
  if (!medicine?.name) return null
  // Spec 113: com volume do rótulo, a leitura da caixa ("2,5 mg / 0,5 mL"); sem ele, como antes.
  const saved = withNormalizedConcentration(medicine)
  const strength = !medicine.dosage_per_pill
    ? ''
    : saved.concentration_volume_ml
      ? ` ${formatConcentration(saved.dosage_per_pill, saved.dosage_unit, saved.concentration_volume_ml)}`
      : ` ${medicine.dosage_per_pill} ${medicine.dosage_unit ?? ''}`.trimEnd()
  const times = Array.isArray(treatment?.time_schedule) ? treatment.time_schedule.join(', ') : ''
  const dose = treatment?.dosage_per_intake ? `${treatment.dosage_per_intake} por dose` : ''
  const detail = [dose, times].filter(Boolean).join(' · ')
  return { name: `${medicine.name}${strength}`, detail: detail || null }
}

type ConsentVariant = 'empty' | 'medicine_only' | 'full'

// Título, corpo e CTA por variante (fora do componente: só lê argumentos).
function consentTexts(variant: ConsentVariant, later: boolean, name: string) {
  if (variant === 'empty') return { title: COPY.emptyTitle, body: COPY.emptyBody, cta: COPY.emptyCta }
  if (!later) return { title: COPY.title, body: COPY.body, cta: COPY.cta }
  return variant === 'medicine_only'
    ? { title: COPY.laterMedicineTitle, body: COPY.laterMedicineBody(name), cta: COPY.laterCta }
    : { title: COPY.laterFullTitle, body: COPY.laterFullBody(name), cta: COPY.laterCta }
}

export default function OnboardingConsentStep() {
  const navigation = useNavigation<any>()
  const route = useRoute<any>()
  const { medicine, medicineSource, medicineInjectableUse, treatment, stockTracking, writeSetup, finish, markCompleted, skip } = useOnboarding()
  const { askTakenToday } = useTakenToday()
  const gate = useConsentGate()
  const { refresh: refreshStockTracking } = useStockTracking()
  const { show } = useToast()

  const [health, setHealth] = useState(false)
  const [transfer, setTransfer] = useState(false)
  const [healthError, setHealthError] = useState(false)
  const [details, setDetails] = useState<ConsentBoxVariant | null>(null)
  const [refuseOpen, setRefuseOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const requested: ConsentVariant | undefined = route.params?.variant
  const variant: ConsentVariant =
    !medicine || requested === 'empty' ? 'empty' : (requested ?? (treatment ? 'full' : 'empty'))
  const empty = variant === 'empty'
  const medicineOnly = variant === 'medicine_only'
  // Só o "Terminar depois" passa `step`; o fluxo normal (estoque › Continuar) não.
  const finishStep = route.params?.step
  const later = !empty && finishStep != null
  const texts = consentTexts(variant, later, medicine?.name ?? '')
  const summary = useMemo(
    () => (empty ? null : summaryLines(medicine, medicineOnly ? null : treatment)),
    [empty, medicineOnly, medicine, treatment],
  )
  const headerProps = useMemo(() => ({ step: 4, totalSteps: 4, onBack: () => navigation.goBack() }), [navigation])

  const handleHealthChange = useCallback((next: boolean) => {
    setHealth(next)
    if (next) setHealthError(false)
  }, [])

  const handleSave = useCallback(async () => {
    if (!health) {
      setHealthError(true)
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await timed(gate.grantV04({ transfer }))
      if (!res.ok) {
        setError(COPY.grantError)
        setSaving(false)
        return
      }
      if (transfer && !res.transferOk) show(COPY.transferNotSaved, { variant: 'info', duration: 6000 })

      if (empty) {
        await timed(finish())
        return
      }

      // Só remédio (AC1.1): `treatment` do contexto é rascunho do passo "quando" — não grava.
      const { remind, protocol: savedProtocol } = await writeSetup({ medicine, medicineSource, medicineInjectableUse, treatment: medicineOnly ? null : treatment, stockTracking })
      if (later) {
        logEvent(EVENTS.ONBOARDING_FINISH_LATER, {
          surface: SURFACES.MOBILE,
          step: finishStep,
          saved: medicineOnly ? 'medicine' : 'medicine_treatment',
        })
      }
      // O provider lê a preferência UMA vez (no login) — sem este refresh, o app abre com o valor
      // lido ANTES desta escolha (aba Estoque para quem escolheu dose-only).
      await timed(refreshStockTracking())

      // Ponto de intenção: só pede permissão de push se a pessoa LIGOU o lembrete no passo de tratamento.
      if (remind) {
        const { granted } = await enablePushAtIntent({ supabase, entryPoint: PERMISSION_ENTRY_POINTS.ONBOARDING }).catch(() => ({ granted: false }))
        if (!granted) show('Tudo bem! Você pode ligar os lembretes depois em Configurações.', { variant: 'info', duration: 6000 })
      }

      // Opção 2 leva ao saldo inicial. Marca a conclusão ANTES de navegar: o setup já está gravado e o
      // saldo é opcional — matar o app ali reabriria o wizard (classe do AP-283, spec 044 F4b).
      // "Você já tomou hoje?" só depois do estoque — com saldo, no fim do passo de saldo.
      if (stockTracking) {
        await timed(markCompleted())
        setSaving(false)
        navigation.navigate(ROUTES.ONBOARDING_STOCK_INITIAL_BALANCE, { takenTodayProtocol: savedProtocol })
        return
      }
      if (savedProtocol) await askTakenToday({ protocol: savedProtocol, medicine, entryPoint: 'onboarding', newTreatment: true })
      await timed(finish())
    } catch (err) {
      setSaving(false)
      setError(err?.message ?? 'Não foi possível concluir. Tente de novo.')
    }
  }, [health, transfer, gate, show, empty, medicineOnly, later, finishStep, finish, writeSetup, medicine, medicineSource, medicineInjectableUse, treatment, stockTracking, refreshStockTracking, markCompleted, navigation, askTakenToday])

  // "Sair sem salvar" = descarta o remédio/tratamento em memória (nada gravado). 125-1a (smoke 18/11): com o A
  // já marcado, aproveita as caixas desta tela e conclui aqui (grant + finish) — antes reabria o MESMO
  // consentimento em branco (variante `empty`). Sem o A: mesmo erro na caixa do "Salvar e terminar depois".
  const handleExitWithoutSaving = useCallback(async () => {
    if (!health) {
      setHealthError(true)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await skip(finishStep, { inPlace: true })
      const res = await timed(gate.grantV04({ transfer }))
      if (!res.ok) {
        setError(COPY.grantError)
        setSaving(false)
        return
      }
      if (transfer && !res.transferOk) show(COPY.transferNotSaved, { variant: 'info', duration: 6000 })
      await timed(finish())
    } catch (err) {
      setSaving(false)
      setError(err?.message ?? 'Não foi possível concluir. Tente de novo.')
    }
  }, [health, skip, finishStep, gate, transfer, show, finish])

  const handleDiscard = useCallback(async () => {
    await endSession('logout')
  }, [])

  const handleDelete = useCallback(() => {
    setRefuseOpen(false)
    navigation.navigate(ROUTES.DELETE_ACCOUNT)
  }, [navigation])

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <OnboardingHeader {...(headerProps as any)} />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.title} accessibilityRole="header">{texts.title}</Text>
        <Text style={styles.subtitle}>{texts.body}</Text>

        {summary ? (
          <View style={styles.summary}>
            <Text style={styles.summaryName}>{summary.name}</Text>
            {summary.detail ? <Text style={styles.summaryDetail}>{summary.detail}</Text> : null}
          </View>
        ) : null}

        <View style={styles.boxes}>
          <ConsentBox
            variant="health"
            checked={health}
            onChange={handleHealthChange}
            onDetails={() => setDetails('health')}
            disabled={saving}
            errorMessage={healthError ? COPY.errorNoHealth : null}
          />
          <ConsentBox
            variant="transfer"
            checked={transfer}
            onChange={setTransfer}
            onDetails={() => setDetails('transfer')}
            disabled={saving}
          />
        </View>

        {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">{error}</Text> : null}
      </ScrollView>

      <FormActions
        primaryLabel={texts.cta}
        onPrimary={handleSave}
        primaryLoading={saving}
        footer={
          <>
          {later ? (
            <>
              <Pressable style={styles.later} onPress={() => navigation.goBack()} disabled={saving} accessibilityRole="button" accessibilityLabel={COPY.laterContinue}>
                <Text style={styles.laterLink}>{COPY.laterContinue}</Text>
              </Pressable>
              <Pressable style={styles.later} onPress={handleExitWithoutSaving} disabled={saving} accessibilityRole="button" accessibilityLabel={COPY.laterExit}>
                <Text style={styles.laterText}>{COPY.laterExit}</Text>
              </Pressable>
            </>
          ) : (
          <Pressable
            style={styles.later}
            onPress={() => setRefuseOpen(true)}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel={COPY.later}
          >
            <Text style={styles.laterText}>{COPY.later}</Text>
          </Pressable>
          )}
          </>
        }
      />

      <ConsentDetailsSheet variant={details} onClose={() => setDetails(null)} />
      {refuseOpen ? (
        <OnboardingRefuseSheet onBack={() => setRefuseOpen(false)} onDiscard={handleDiscard} onDelete={handleDelete} />
      ) : null}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.screen },
  scroll: { flexGrow: 1, paddingHorizontal: spacing[6], paddingTop: spacing[4], paddingBottom: spacing[6] },
  title: {
    fontSize: 24,
    fontFamily: typography.fontFamily.bold || 'System',
    fontWeight: '800',
    color: colors.text.primary,
    marginBottom: spacing[2],
  },
  subtitle: {
    fontSize: 15,
    fontFamily: typography.fontFamily.regular || 'System',
    color: colors.text.secondary,
    lineHeight: 22,
    marginBottom: spacing[4],
  },
  summary: {
    padding: spacing[4],
    marginBottom: spacing[4],
    borderRadius: borderRadius.lg,
    backgroundColor: colors.bg.card,
    borderWidth: 1,
    borderColor: colors.border.default,
  },
  summaryName: { fontSize: 16, fontWeight: '700', color: colors.text.primary },
  summaryDetail: { fontSize: 14, color: colors.text.secondary, marginTop: 2 },
  boxes: { gap: spacing[3] },
  error: { marginTop: spacing[3], fontSize: 14, fontWeight: '600', color: colors.status.error },
  later: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: spacing[2] },
  laterText: { fontSize: 15, fontWeight: '600', color: colors.text.secondary },
  // hi-fi O-7: "Continuar o cadastro" em link primário; "Sair sem salvar" apagado.
  laterLink: { fontSize: 15, fontWeight: '600', color: colors.brand.primary },
})
