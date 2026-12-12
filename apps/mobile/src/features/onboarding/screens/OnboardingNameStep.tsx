// OnboardingNameStep — F-3 "Qual é o nome?" (spec 125, AC2.0/AC2.1b, FR-012).
// Vem com o texto da busca e roda a sugestão da 119 B de novo ("Você quis dizer…"). Tocar a sugestão
// segue o mesmo caminho de quem achou na busca ("Confira o remédio"); "Continuar com "{texto}"" segue à mão.
// Com nome digitado já há remédio ⇒ sem "Pular" no topo (AC1.0). "Terminar depois" só após a dosagem
// (PO 2026-11-17, C-1: o Zod exige unidade). Pomada não tem dosagem: o nome completa o remédio.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Text, ScrollView, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation, useRoute } from '@react-navigation/native'
import FormInput from '@shared/components/form/FormInput'
import FormActions from '@shared/components/form/FormActions'
import { CatalogFieldSuggestions } from '@medications/components/CatalogSuggestionList'
import { useCatalogSuggestionSheet } from '@medications/hooks/useCatalogSuggestionSheet'
import ActiveIngredientField from '@medications/components/ActiveIngredientField'
import { ROUTES } from '@navigation/routes'
import KeyboardShell from '@shared/components/form/KeyboardShell'
import { useOnboarding } from '../OnboardingContext'
import OnboardingHeader from '@features/onboarding/components/OnboardingHeader'
import { buildManualMedicine, manualIntakeUnit, skipsStrength } from '@features/onboarding/utils/manualMedicine'
import { colors, spacing, typography } from '@shared/styles/tokens'

export default function OnboardingNameStep() {
  // States (R-010)
  const navigation = useNavigation<any>()
  const route = useRoute<any>()
  const { setMedicine, setMedicineSource, setMedicineIntakeUnit, setMedicineInjectableUse, ingredientDraft, setIngredientDraft } = useOnboarding()
  const presentation: string = route.params?.presentation
  const [name, setName] = useState<string>(route.params?.query ?? '')
  // Princípio ativo opcional (sugestões só de molécula).
  const [ingredient, setIngredient] = useState<string>(ingredientDraft ?? '')

  // Memos
  const values = useMemo(() => ({ name }), [name])
  const catalog = useCatalogSuggestionSheet<'name'>({ values })
  const trimmed = name.trim()
  const headerProps = useMemo(() => ({ step: 1, totalSteps: 4, onBack: () => navigation.goBack() }), [navigation])

  const handleChange = useMemo(() => catalog.bindChange((_field: string, value: string) => setName(value ?? '')), [catalog])
  const { activate } = catalog

  // Effects
  // AC2.1b: a sugestão roda de novo com o texto vindo da busca, sem esperar digitar.
  useEffect(() => {
    if (route.params?.query) activate('name')
  }, [activate, route.params?.query])

  // Handlers
  const handleIngredientChange = useCallback((value: string) => {
    setIngredient(value)
    setIngredientDraft?.(value)
  }, [setIngredientDraft])

  // Sugestão escolhida = "achou na busca": o "Confira" aplica a caixa e marca a forma única.
  const handleSuggestion = useCallback(
    (selection) => navigation.navigate(ROUTES.ONBOARDING_MEDICINE_FORM, { searchSelection: selection }),
    [navigation],
  )

  const handleContinue = useCallback(() => {
    if (!trimmed) return
    if (skipsStrength(presentation)) {
      setMedicine(buildManualMedicine({ name: trimmed, presentation, active_ingredient: ingredient }))
      setMedicineSource('manual')
      setMedicineInjectableUse(null)
      setMedicineIntakeUnit(manualIntakeUnit(presentation, null))
      navigation.navigate(ROUTES.ONBOARDING_TREATMENT)
      return
    }
    navigation.navigate(ROUTES.ONBOARDING_MEDICINE_STRENGTH, { presentation, name: trimmed, ...(ingredient.trim() ? { activeIngredient: ingredient.trim() } : null) })
  }, [trimmed, ingredient, presentation, setMedicine, setMedicineSource, setMedicineIntakeUnit, setMedicineInjectableUse, navigation])

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <OnboardingHeader {...(headerProps as any)} />
      <KeyboardShell>
        <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.title} accessibilityRole="header">Qual é o nome?</Text>
          <FormInput name="name" label="Nome do remédio" required value={name} onChange={handleChange} />
          <CatalogFieldSuggestions catalog={catalog} field="name" onSheetSelect={handleSuggestion} />
          <ActiveIngredientField label="Qual o princípio ativo? (opcional)" value={ingredient} onChange={handleIngredientChange} />
        </ScrollView>
        <FormActions
          primaryLabel={trimmed ? `Continuar com "${trimmed}"` : 'Continuar'}
          onPrimary={handleContinue}
          primaryDisabled={!trimmed}
          primaryLoading={false}
        />
      </KeyboardShell>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg.screen },
  flex: { flex: 1 },
  scroll: { paddingHorizontal: spacing[5], paddingTop: spacing[2], paddingBottom: spacing[8], gap: spacing[4] },
  title: { fontSize: 26, fontWeight: '800', color: colors.text.primary, letterSpacing: -0.5, fontFamily: typography.fontFamily.bold },
})
