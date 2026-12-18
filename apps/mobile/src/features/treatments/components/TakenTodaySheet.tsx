// TakenTodaySheet — "Você já tomou/aplicou hoje?" ao salvar um tratamento.
// Lista os horários de hoje que já passaram; marca só os que a pessoa escolher. Nada marcado
// de início: o app não presume que alguém tomou.

import { useState } from 'react'
import { View, Text, Pressable, Modal, StyleSheet, Platform, StatusBar, ActivityIndicator, ScrollView } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Info } from 'lucide-react-native'
import { colors, spacing, borderRadius, typography } from '@shared/styles/tokens'

export interface TakenTodaySlot {
  /** Chave estável (instante ISO). */
  key: string
  /** "08:00" no fuso do dono. */
  label: string
  /** Ocorrência de ontem (aplicação de ontem num tratamento recém-criado). */
  yesterday?: boolean
}

interface TakenTodaySheetProps {
  visible: boolean
  /** Nome + concentração · dose por tomada · frequência do tratamento (desambigua remédios homônimos). */
  summary: string
  /** "tomou" ou "aplicou" (injetável). */
  verb: 'tomou' | 'aplicou'
  /** O tratamento acabou de ser criado (ou de ter a agenda alterada). */
  origin: 'created' | 'updated'
  slots: TakenTodaySlot[]
  busy: boolean
  onConfirm: (keys: string[]) => void
  onDismiss: () => void
}

function titleFor(verb: string, slots: TakenTodaySlot[], anyYesterday: boolean): string {
  if (slots.length !== 1) return anyYesterday ? `Já ${verb} alguma dessas doses?` : `Já ${verb} alguma dose de hoje?`
  const [slot] = slots
  return slot.yesterday ? `Já ${verb} a dose de ontem, às ${slot.label}?` : `Já ${verb} a dose das ${slot.label} de hoje?`
}

export default function TakenTodaySheet({ visible, summary, verb, origin, slots, busy, onConfirm, onDismiss }: TakenTodaySheetProps) {
  // States
  const [picked, setPicked] = useState<string[]>([])
  const single = slots.length === 1
  // Marcação de uma pergunta anterior não vale para os horários de outra.
  const chosen = picked.filter((k) => slots.some((s) => s.key === k))

  // Handlers
  const toggle = (key: string) => setPicked((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  const confirm = () => {
    const keys = single ? [slots[0].key] : chosen
    setPicked([])
    onConfirm(keys)
  }
  const dismiss = () => {
    setPicked([])
    onDismiss()
  }
  const firstPerson = verb === 'aplicou' ? 'apliquei' : 'tomei'
  const done = verb === 'aplicou' ? 'aplicada' : 'tomada'
  const context = origin === 'created' ? 'TRATAMENTO CRIADO' : 'TRATAMENTO ATUALIZADO'
  const anyYesterday = slots.some((s) => s.yesterday)
  const title = titleFor(verb, slots, anyYesterday)
  const noLabel = single ? `Não ${firstPerson}, começo pela próxima` : 'Nenhuma, começo pela próxima'

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => {}} statusBarTranslucent>
      <View style={styles.overlay}>
        {/* Fecha só pelas respostas: toque fora ou "voltar" sumiria com a pergunta sem resposta, e ela não volta. */}
        <View style={StyleSheet.absoluteFill} testID="taken-today-backdrop" />
        {Platform.OS === 'android' ? <View style={{ height: StatusBar.currentHeight ?? 0 }} /> : null}
        <SafeAreaView edges={['bottom']} style={styles.sheet} accessibilityViewIsModal testID="taken-today-sheet">
          <View style={styles.grabber} />
          <View style={styles.contextBox}>
            <View style={styles.contextRow}>
              <Info size={14} color={colors.brand.primary} strokeWidth={2.5} />
              <Text style={styles.context} testID="taken-today-context">{context}</Text>
            </View>
            {summary ? <Text style={styles.summary} numberOfLines={1} testID="taken-today-summary">{summary}</Text> : null}
          </View>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {single ? (
            <Text style={styles.body}>{`Se já ${verb}, ela entra no seu histórico como ${done}.`}</Text>
          ) : (
            <>
              <Text style={styles.body}>{`Marque os horários que você já ${verb}. Eles entram no seu histórico.`}</Text>
              <ScrollView style={styles.slotList} testID="taken-today-slots">
              {slots.map((s) => {
                const on = chosen.includes(s.key)
                return (
                  <Pressable
                    key={s.key}
                    style={[styles.slot, on && styles.slotOn]}
                    onPress={() => toggle(s.key)}
                    disabled={busy}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    testID={`taken-today-slot-${s.yesterday ? 'ontem-' : ''}${s.label}`}
                  >
                    <Text style={[styles.slotText, on && styles.slotTextOn]}>{anyYesterday ? `${s.yesterday ? 'Ontem' : 'Hoje'}, ${s.label}` : s.label}</Text>
                  </Pressable>
                )
              })}
              </ScrollView>
            </>
          )}
          <Pressable
            style={({ pressed }) => [styles.cta, (!single && chosen.length === 0) && styles.ctaOff, pressed && styles.pressed]}
            onPress={confirm}
            disabled={busy || (!single && chosen.length === 0)}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || (!single && chosen.length === 0), busy }}
            testID="taken-today-yes"
          >
            {busy ? <ActivityIndicator size="small" color={colors.text.inverse} /> : <Text style={styles.ctaText}>{single ? `Sim, já ${firstPerson}` : 'Registrar'}</Text>}
          </Pressable>
          <Pressable style={({ pressed }) => [styles.dismiss, pressed && styles.pressed]} onPress={dismiss} disabled={busy} accessibilityRole="button" testID="taken-today-no">
            <Text style={styles.dismissText}>{noLabel}</Text>
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.bg.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.bg.card,
    borderTopLeftRadius: borderRadius.lg,
    borderTopRightRadius: borderRadius.lg,
    padding: spacing[5],
    paddingBottom: spacing[6],
  },
  grabber: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border.default, marginBottom: spacing[4] },
  contextBox: { backgroundColor: colors.neutral[50], borderRadius: borderRadius.md, padding: spacing[3], marginBottom: spacing[4] },
  contextRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], marginBottom: spacing[1] },
  context: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: colors.brand.primary },
  summary: { fontSize: 16, fontWeight: '600', color: colors.text.primary },
  title: { fontSize: 20, fontWeight: '700', fontFamily: typography.fontFamily.medium || 'System', color: colors.text.primary, marginBottom: spacing[3] },
  body: { fontSize: 15, color: colors.text.secondary, marginBottom: spacing[4] },
  slotList: { maxHeight: 280 },
  slot: { borderWidth: 1, borderColor: colors.border.default, borderRadius: borderRadius.md, padding: spacing[3], marginBottom: spacing[2] },
  slotOn: { borderColor: colors.brand.primary, backgroundColor: colors.neutral[50] },
  slotText: { fontSize: 16, color: colors.text.primary },
  slotTextOn: { fontWeight: '700', color: colors.brand.primary },
  cta: { backgroundColor: colors.brand.primary, borderRadius: borderRadius.lg, paddingVertical: spacing[4], alignItems: 'center', marginTop: spacing[2] },
  ctaOff: { opacity: 0.5 },
  ctaText: { color: colors.text.inverse, fontSize: 16, fontWeight: '700' },
  dismiss: { paddingVertical: spacing[4], alignItems: 'center' },
  dismissText: { color: colors.text.secondary, fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.85 },
})
