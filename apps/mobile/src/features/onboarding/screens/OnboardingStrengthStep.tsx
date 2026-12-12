// OnboardingStrengthStep — F-4 "Qual é a dosagem?" (spec 125, AC2.3/AC2.6, AC3.4, FR-005/FR-010).
// Número + unidade em chips filtrados pela forma (nenhuma marcada); com /mL, campo único na notação da
// caixa e o número depois da barra só pelo atalho. Injetável passa aqui; a dose por aplicação é no
// passo do tratamento. Nada é gravado (INV-1): o remédio vai para o contexto do wizard.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Text, ScrollView, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation, useRoute } from '@react-navigation/native'
import { medicineCreateSchema, type InjectableUse } from '@dosiq/core'
import { useFormState } from '@shared/hooks/useFormState'
import FormActions from '@shared/components/form/FormActions'
import { useToast } from '@shared/components/feedback/Toast'
import { StrengthFields } from '@medications/components/FormFirstStrength'
import { ROUTES } from '@navigation/routes'
import KeyboardShell from '@shared/components/form/KeyboardShell'
import { useOnboarding } from '../OnboardingContext'
import OnboardingHeader from '@features/onboarding/components/OnboardingHeader'
import FinishLaterButton from '@features/onboarding/components/FinishLaterButton'
import { buildManualMedicine, manualIntakeUnit } from '@features/onboarding/utils/manualMedicine'
import { colors, spacing, typography } from '@shared/styles/tokens'

// Vírgula vira ponto; só dígitos e um ponto (mesma limpeza do "Confira").
function cleanDecimal(value: unknown): string {
  return String(value ?? '')
    .replace(',', '.')
    .replace(/[^\d.]/g, '')
    .replace(/^(\d*\.\d*).*$/, '$1')
}

function formProps(form, name) {
  return {
    value: form.values[name],
    error: form.touched[name] ? form.errors[name] : undefined,
    onChange: form.handleChange,
    onBlur: form.handleBlur,
  }
}

export default function OnboardingStrengthStep() {
  // States (R-010)
  const navigation = useNavigation<any>()
  const route = useRoute<any>()
  const { medicine, setMedicine, setMedicineSource, setMedicineIntakeUnit, medicineInjectableUse, setMedicineInjectableUse, strengthDraft, setStrengthDraft, finishLater } = useOnboarding()
  const { show } = useToast()
  const presentation: string = route.params?.presentation
  const name: string = route.params?.name ?? ''
  const activeIngredient: string | null = route.params?.activeIngredient ?? null
  const isInjectable = presentation === 'injetavel'
  const sameMedicine = !!medicine && medicine.name === name && medicine.presentation === presentation
  // Rascunho de quem voltou ao nome sem confirmar: vale para a mesma forma (as unidades dependem dela).
  const [draft] = useState(() => (!sameMedicine && strengthDraft?.presentation === presentation ? strengthDraft : null))
  // Pergunta obrigatória sem marcação; voltar do tratamento (ou do nome) reabre com a resposta dada.
  const [injectableUse, setInjectableUse] = useState<InjectableUse | null>(
    !isInjectable ? null : sameMedicine ? medicineInjectableUse ?? null : draft?.injectableUse ?? null
  )

  // Último preenchimento, lido ao sair da tela (o listener não re-registra a cada tecla).
  const latest = useRef<{ values: Record<string, any>; injectableUse: InjectableUse | null } | null>(null)

  // Memos
  // Voltar do tratamento reabre com o que já estava no contexto (mesmo remédio).
  const initialValues = useMemo(() => {
    const same = sameMedicine
    return {
      ...buildManualMedicine({ name, presentation, active_ingredient: activeIngredient }),
      dosage_unit: same ? medicine.dosage_unit : draft?.dosage_unit ?? null,
      dosage_per_pill: same ? medicine.dosage_per_pill : draft?.dosage_per_pill ?? '',
      concentration_volume_ml: same ? medicine.concentration_volume_ml : draft?.concentration_volume_ml ?? '',
    }
  }, [medicine, sameMedicine, draft, name, presentation, activeIngredient])
  const form = useFormState(medicineCreateSchema, { initialValues })
  const headerProps = useMemo(() => ({ step: 1, totalSteps: 4, onBack: () => navigation.goBack() }), [navigation])

  // Effects
  // Sair da tela (voltar) guarda o que foi preenchido; confirmar limpa (o remédio vai para o contexto).
  useEffect(() => {
    latest.current = { values: form.values, injectableUse }
  }, [form.values, injectableUse])
  useEffect(() => navigation.addListener('beforeRemove', () => {
    if (!latest.current) return
    const { values, injectableUse: use } = latest.current
    setStrengthDraft?.({
      presentation,
      injectableUse: use,
      dosage_unit: values.dosage_unit ?? null,
      dosage_per_pill: values.dosage_per_pill ?? '',
      concentration_volume_ml: values.concentration_volume_ml ?? '',
    })
  }), [navigation, presentation, setStrengthDraft])

  // Handlers
  const handleDecimal = useCallback((field, value) => form.handleChange(field, cleanDecimal(value)), [form])
  const handleUnit = useCallback((unit: string) => form.handleChange('dosage_unit', unit), [form])
  // Trocar a resposta limpa unidade e volume (o valor de um modo não vale no outro).
  const handleInjectableUse = useCallback((use: InjectableUse) => {
    if (use === injectableUse) return
    setInjectableUse(use)
    form.setValues({ ...form.values, dosage_unit: null, concentration_volume_ml: '' })
  }, [form, injectableUse])

  // Valida e põe o remédio no contexto; `false` = faltou algo (toast já mostrado).
  const commitMedicine = useCallback((): boolean => {
    if (isInjectable && !injectableUse) {
      show('Escolha como você usa cada frasco, caneta ou seringa.', { variant: 'error' })
      return false
    }
    const unit = form.values.dosage_unit as string | null
    const dose = String(form.values.dosage_per_pill ?? '').trim()
    if (!unit || !dose) {
      show(!dose ? 'Digite o valor da dosagem.' : 'Escolha a unidade da dosagem.', { variant: 'error' })
      return false
    }
    if (!form.validate()) {
      show('Verifique os campos destacados', { variant: 'error' })
      return false
    }
    setMedicine(form.values)
    setMedicineSource('manual')
    setMedicineIntakeUnit(manualIntakeUnit(presentation, unit))
    setMedicineInjectableUse(isInjectable ? injectableUse : null)
    setStrengthDraft?.(null)
    return true
  }, [form, show, setMedicine, setMedicineSource, setMedicineIntakeUnit, setMedicineInjectableUse, setStrengthDraft, presentation, isInjectable, injectableUse])

  const handleContinue = useCallback(() => {
    if (commitMedicine()) navigation.navigate(ROUTES.ONBOARDING_TREATMENT)
  }, [commitMedicine, navigation])

  // 125 (C-1): "Terminar depois" só com a dosagem completa — o Zod do core exige a unidade.
  const handleFinishLater = useCallback(() => {
    if (commitMedicine()) finishLater(1, 'medicine_only')
  }, [commitMedicine, finishLater])

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <OnboardingHeader {...(headerProps as any)} />
      <KeyboardShell>
        <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.title} accessibilityRole="header">Qual é a dosagem?</Text>
          <Text style={styles.subtitle}>O número escrito na caixa ou no frasco.</Text>
          <StrengthFields
            presentation={presentation}
            doseInputProps={{ ...formProps(form, 'dosage_per_pill'), onChange: handleDecimal }}
            unit={form.values.dosage_unit as string | null}
            onUnitChange={handleUnit}
            volumeInputProps={{ ...formProps(form, 'concentration_volume_ml'), onChange: handleDecimal }}
            {...(isInjectable ? { injectableUse, onInjectableUseChange: handleInjectableUse } : null)}
          />
        </ScrollView>
        <FormActions primaryLabel="Continuar" onPrimary={handleContinue} primaryDisabled={isInjectable && !injectableUse} primaryLoading={false} footer={<FinishLaterButton onPress={handleFinishLater} />} />
      </KeyboardShell>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.screen },
  flex: { flex: 1 },
  scroll: { paddingHorizontal: spacing[5], paddingTop: spacing[2], paddingBottom: spacing[8], gap: spacing[4] },
  title: { fontSize: 26, fontWeight: '800', color: colors.text.primary, letterSpacing: -0.5, fontFamily: typography.fontFamily.bold },
  subtitle: { fontSize: 15, color: colors.text.secondary, lineHeight: 21, marginTop: -spacing[2] },
})
