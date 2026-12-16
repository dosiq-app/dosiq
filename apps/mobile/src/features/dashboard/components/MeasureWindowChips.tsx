// MeasureWindowChips.tsx — seletor de janela 7d · 30d · Tratamento das linhas de medida da Hoje
// (peso, glicemia e pressão usam o mesmo, para as linhas do módulo se parecerem).

import { View, Text, Pressable, StyleSheet } from 'react-native'
import { colors, spacing } from '@shared/styles/tokens'
import type { WeightWindow } from '@dashboard/utils/treatmentWeek'

const WINDOW_LABEL: Record<WeightWindow, string> = { '7d': '7d', '30d': '30d', treatment: 'Tratamento' }
const WINDOWS: WeightWindow[] = ['7d', '30d', 'treatment']

export default function MeasureWindowChips({ windowSel, onWindow }: { windowSel: WeightWindow; onWindow: (w: WeightWindow) => void }) {
  return (
    <View style={styles.windows} accessibilityRole="tablist">
      {WINDOWS.map((w) => {
        const on = windowSel === w
        return (
          <Pressable key={w} onPress={() => onWindow(w)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: on }} testID={`measure-window-${w}`}>
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{WINDOW_LABEL[w]}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  windows: { flexDirection: 'row', gap: spacing[2], marginTop: spacing[3] },
  chip: { minHeight: 36, paddingHorizontal: spacing[3], borderRadius: 18, borderWidth: 1, borderColor: colors.border.light, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.status.infoLight, borderColor: colors.status.info },
  chipText: { fontSize: 13, color: colors.text.secondary },
  chipTextOn: { color: colors.status.info, fontWeight: '700' },
})
