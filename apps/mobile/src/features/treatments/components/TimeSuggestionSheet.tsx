// TimeSuggestionSheet — confirma a troca de UM horário do lembrete pelo horário em que a pessoa
// tem registrado a dose. O valor vem do registro dela; a troca só acontece no toque em confirmar.

import { View, Text, Modal, Pressable, StyleSheet, Platform, StatusBar } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as LucideIcons from 'lucide-react-native'
import { selectionTap } from '@shared/utils/haptics'
import { colors, spacing, borderRadius, typography } from '@shared/styles/tokens'

const { Clock, ArrowRight } = LucideIcons as any

interface TimeSuggestionSheetProps {
  open: boolean
  from: string | null
  to: string | null
  saving?: boolean
  onClose: () => void
  onConfirm: () => void
}

export default function TimeSuggestionSheet({ open, from, to, saving = false, onClose, onConfirm }: TimeSuggestionSheetProps) {
  // Handlers
  function handleCancel() {
    if (saving) return
    selectionTap()
    onClose()
  }

  function handleConfirm() {
    if (saving) return
    onConfirm()
  }

  return (
    <Modal visible={!!open} transparent animationType="slide" onRequestClose={handleCancel} statusBarTranslucent>
      <View style={styles.root}>
        {Platform.OS === 'android' ? <View style={{ height: StatusBar.currentHeight ?? 0 }} /> : null}
        <Pressable style={styles.backdrop} onPress={handleCancel} accessibilityLabel="Fechar" />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.iconWrap}>
            <Clock size={28} color={colors.brand.primary} strokeWidth={2} />
          </View>

          <Text style={styles.title}>Alterar o horário do lembrete?</Text>
          <Text style={styles.body}>Nas últimas 4 semanas você registrou esta dose por volta de {to}.</Text>

          <View style={styles.swap} accessibilityLabel={`Lembrete das ${from} passa para ${to}`}>
            <Text style={styles.timeOld}>{from}</Text>
            <ArrowRight size={20} color={colors.text.muted} strokeWidth={2} />
            <Text style={styles.timeNew}>{to}</Text>
          </View>

          <Text style={styles.note}>Os outros horários continuam iguais.</Text>

          <View style={styles.actions}>
            <Pressable
              onPress={handleCancel}
              disabled={saving}
              style={({ pressed }) => [styles.btn, styles.btnCancel, pressed && !saving && styles.btnPressed, saving && styles.btnDisabled]}
              accessibilityRole="button"
              accessibilityLabel="Agora não"
              accessibilityState={{ disabled: saving }}
            >
              <Text style={styles.btnCancelText}>Agora não</Text>
            </Pressable>
            <Pressable
              onPress={handleConfirm}
              disabled={saving}
              style={({ pressed }) => [styles.btn, styles.btnConfirm, pressed && !saving && styles.btnPressed, saving && styles.btnDisabled]}
              accessibilityRole="button"
              accessibilityLabel={`Alterar lembrete para ${to}`}
              accessibilityState={{ disabled: saving, busy: saving }}
            >
              <Text style={styles.btnConfirmText}>{saving ? 'Alterando…' : 'Alterar lembrete'}</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.bg.overlay },
  sheet: {
    backgroundColor: colors.bg.card,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    padding: spacing[5],
    paddingBottom: spacing[6],
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: borderRadius.full,
    backgroundColor: colors.neutral[300],
    marginBottom: spacing[4],
  },
  iconWrap: {
    alignSelf: 'center',
    width: 56,
    height: 56,
    borderRadius: borderRadius.full,
    backgroundColor: colors.neutral[100],
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[3],
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text.primary,
    textAlign: 'center',
    fontFamily: typography.fontFamily.bold,
    marginBottom: spacing[2],
  },
  body: { fontSize: 14, color: colors.text.secondary, textAlign: 'center', lineHeight: 20, marginBottom: spacing[4] },
  swap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[4],
    backgroundColor: colors.neutral[100],
    borderRadius: borderRadius.md,
    paddingVertical: spacing[4],
    marginBottom: spacing[2],
  },
  timeOld: { fontSize: 22, fontWeight: '600', color: colors.text.muted, textDecorationLine: 'line-through' },
  timeNew: { fontSize: 22, fontWeight: '700', color: colors.text.primary },
  note: { fontSize: 12, color: colors.text.secondary, textAlign: 'center', marginBottom: spacing[4] },
  actions: { flexDirection: 'row', gap: spacing[3], paddingTop: spacing[1] },
  btn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing[4],
    borderRadius: borderRadius.md,
  },
  btnCancel: { backgroundColor: colors.neutral[100] },
  btnConfirm: { backgroundColor: colors.brand.primary },
  btnPressed: { opacity: 0.85 },
  btnDisabled: { opacity: 0.6 },
  btnCancelText: { fontSize: 15, fontWeight: '700', color: colors.text.primary },
  btnConfirmText: { fontSize: 15, fontWeight: '700', color: colors.text.inverse },
})
