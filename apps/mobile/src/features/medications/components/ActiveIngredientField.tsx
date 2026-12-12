// ActiveIngredientField — campo de princípio ativo com sugestões só de MOLÉCULA (base ANVISA, uma por
// associação). Tocar uma sugestão só preenche o texto: nunca escolhe caixa, registro ou dose.

import { useCallback, useMemo, useState } from 'react'
import { View, Text, Pressable, StyleSheet } from 'react-native'
import FormInput from '@shared/components/form/FormInput'
import { useActiveIngredientSuggestions } from '@medications/hooks/useCatalogSuggestions'
import { colors, spacing } from '@shared/styles/tokens'

interface ActiveIngredientFieldProps {
  label: string
  value: string | null | undefined
  onChange: (value: string) => void
  error?: string
  onBlur?: (name: string) => void
}

export default function ActiveIngredientField({ label, value, onChange, error, onBlur }: ActiveIngredientFieldProps) {
  const [typing, setTyping] = useState(false)
  const text = value ?? ''
  const suggestions = useActiveIngredientSuggestions(text, { enabled: typing })
  const options = useMemo(() => [...suggestions.exact, ...suggestions.approx], [suggestions])

  const handleChange = useCallback((_field: string, next: string) => {
    onChange(next ?? '')
    setTyping(true)
  }, [onChange])
  const handlePick = useCallback((next: string) => {
    onChange(next)
    setTyping(false)
  }, [onChange])

  return (
    <View>
      <FormInput name="active_ingredient" label={label} value={text} onChange={handleChange} error={error} onBlur={onBlur} />
      {options.length > 0 ? (
        <View style={styles.list} testID="ingredient-suggestions">
          {options.map((option) => (
            <Pressable
              key={option}
              onPress={() => handlePick(option)}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              accessibilityRole="button"
              accessibilityLabel={`Usar ${option}`}
            >
              <Text style={styles.text} numberOfLines={1}>{option}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { marginTop: spacing[2], borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.bg.card, overflow: 'hidden' },
  row: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing[4], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border.default },
  rowPressed: { backgroundColor: colors.neutral[100] },
  text: { fontSize: 15, color: colors.text.primary },
})
