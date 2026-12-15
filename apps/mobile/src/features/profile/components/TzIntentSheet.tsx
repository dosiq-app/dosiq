// TzIntentSheet.jsx — bottom sheet de intenção na troca de fuso (F4.3f.2).
// Espelha LogoutSheet (R-233: statusBarTranslucent + spacer Android).
//
// Ambas as opções PERSISTEM o tz novo; a diferença é o destino das doses:
//  - "Estou aqui só de viagem": mantém a agenda original (instante absoluto), só muda o render;
//  - "Me mudei": re-ancora todas as doses futuras no fuso local.
// Fechar/backdrop = cancelar (nada muda).

import { View, Text, Modal, Pressable, StyleSheet, Platform, StatusBar, ActivityIndicator } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
// TODO(040-strict): named imports do lucide-react-native batem em TS2305 sob nodenext
import * as LucideIcons from 'lucide-react-native'
const { Plane, Home } = LucideIcons as any
import { colors, spacing, borderRadius, typography } from '@shared/styles/tokens'
import { timezoneCityLabel } from '@dosiq/core'

/**
 * `context`: 'settings' = a pessoa escolheu outro fuso no Perfil; 'device' = o card da Hoje viu o
 * aparelho em outro fuso que a agenda (toTz = aparelho, fromTz = agenda).
 */
export default function TzIntentSheet({ prompt, applying, onTravel, onMove, onCancel, context = 'settings' }: {
  prompt: { fromTz: string; toTz: string } | null
  applying: false | 'travel' | 'move'
  onTravel: () => void
  onMove: () => void
  onCancel: () => void
  context?: 'settings' | 'device'
}) {
  if (!prompt) return null
  const cidadeNova = timezoneCityLabel(prompt.toTz)
  const cidadeAntiga = timezoneCityLabel(prompt.fromTz)

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={onCancel}
      statusBarTranslucent
    >
      {Platform.OS === 'android' ? (
        <View style={{ height: StatusBar.currentHeight ?? 0 }} />
      ) : null}
      <Pressable style={styles.backdrop} onPress={applying ? undefined : onCancel} />
      <SafeAreaView edges={['bottom']} style={styles.sheet}>
        <View style={styles.handle} />

        {context === 'device' ? (
          <>
            <Text style={styles.title}>Usar o fuso de {cidadeNova}?</Text>
            <Text style={styles.description}>
              Suas doses seguem o horário de {cidadeAntiga}. O que fazer com os horários delas?
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.title}>Seu fuso horário mudou</Text>
            <Text style={styles.description}>
              Você alterou para {cidadeNova}, antes era {cidadeAntiga}. O que fazer com os
              horários das suas doses?
            </Text>
          </>
        )}

        <Pressable
          onPress={onTravel}
          disabled={!!applying}
          style={({ pressed }) => [styles.option, (pressed || !!applying) && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Estou aqui só de viagem"
        >
          {applying === 'travel' ? (
            <ActivityIndicator size="small" color={colors.brand.primary} />
          ) : (
            <View style={styles.optionInner}>
              <Plane size={20} color={colors.brand.primary} strokeWidth={2} />
              <View style={styles.optionTextWrap}>
                <Text style={styles.optionLabel}>Estou aqui só de viagem</Text>
                <Text style={styles.optionDesc}>
                  Suas doses continuam na hora de{' '}
                  <Text style={styles.optionDescStrong}>{cidadeAntiga}</Text>, só que recalculadas pro relógio daqui.
                </Text>
              </View>
            </View>
          )}
        </Pressable>

        <Pressable
          onPress={onMove}
          disabled={!!applying}
          style={({ pressed }) => [styles.option, (pressed || !!applying) && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Me mudei para ${cidadeNova}`}
        >
          {applying === 'move' ? (
            <ActivityIndicator size="small" color={colors.brand.primary} />
          ) : (
            <View style={styles.optionInner}>
              <Home size={20} color={colors.brand.primary} strokeWidth={2} />
              <View style={styles.optionTextWrap}>
                <Text style={styles.optionLabel}>Me mudei para {cidadeNova}</Text>
                <Text style={styles.optionDesc}>
                  Suas doses permanecem no horário original, agora no fuso de{' '}
                  <Text style={styles.optionDescStrong}>{cidadeNova}</Text>.
                </Text>
              </View>
            </View>
          )}
        </Pressable>

        <Pressable
          onPress={onCancel}
          disabled={!!applying}
          style={({ pressed }) => [styles.btnCancel, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Cancelar"
        >
          <Text style={styles.btnCancelText}>Cancelar</Text>
        </Pressable>
      </SafeAreaView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.bg.overlay,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bg.card,
    borderTopLeftRadius: borderRadius.xl,
    borderTopRightRadius: borderRadius.xl,
    paddingHorizontal: spacing[5],
    paddingTop: spacing[2],
    paddingBottom: spacing[6],
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.neutral[300],
    alignSelf: 'center',
    marginBottom: spacing[4],
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text.primary,
    fontFamily: typography.fontFamily.bold,
    marginBottom: spacing[2],
  },
  description: {
    fontSize: 14,
    color: colors.text.secondary,
    lineHeight: 20,
    marginBottom: spacing[5],
  },
  option: {
    minHeight: 64,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border.default,
    backgroundColor: colors.bg.card,
    justifyContent: 'center',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    marginBottom: spacing[3],
  },
  optionInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  optionTextWrap: {
    flex: 1,
  },
  optionLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: 2,
  },
  optionDescStrong: {
    fontWeight: '700',
    color: colors.text.primary,
  },
  optionDesc: {
    fontSize: 12,
    color: colors.text.secondary,
    lineHeight: 16,
  },
  btnCancel: {
    height: 44,
    marginTop: spacing[1],
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text.secondary,
  },
  pressed: {
    opacity: 0.85,
  },
})
