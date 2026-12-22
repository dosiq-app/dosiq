// ResetPasswordScreen — nova senha depois do link/código de recuperação.
// Troca completa (nova senha → novo login → encerra as outras sessões) ou Cancelar (sai só deste
// aparelho). Enquanto esta tela está na frente, nada do app logado monta.

import { useState } from 'react'
import {
  Alert,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Image,
  ScrollView,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import KeyboardShell from '@shared/components/form/KeyboardShell'
import { CheckCircle, Eye, EyeOff } from 'lucide-react-native'
import { cancelPasswordRecovery, completePasswordRecovery } from '../platform/auth/authService'
import { colors, spacing, typography } from '@shared/styles/tokens'

export default function ResetPasswordScreen({ route }) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)
  const [othersSignedOut, setOthersSignedOut] = useState(true)

  const busy = loading || cancelling

  async function handleSubmit() {
    if (busy) return
    setLoading(true)
    setError(null)

    const result = await completePasswordRecovery(password, confirmPassword)

    if (result.success === false) {
      setLoading(false)
      setError(result.error)
      return
    }

    if (result.outcome === 'relogin_required') {
      // A sessão do link já foi encerrada; a árvore troca para o login por conta própria.
      Alert.alert('Senha alterada', 'Entre com o seu e-mail e a senha nova.')
      return
    }

    setPassword('')
    setConfirmPassword('')
    setOthersSignedOut(result.othersSignedOut)
    setLoading(false)
    setDone(true)
  }

  async function handleCancel() {
    if (busy) return
    setCancelling(true)
    const { success } = await cancelPasswordRecovery()
    if (!success) {
      setCancelling(false)
      setError('Não foi possível sair agora. Tente de novo.')
    }
  }

  if (done) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.successContainer}>
          <CheckCircle
            size={80}
            color={colors.brand.primary}
            style={styles.successIcon}
          />
          <Text style={styles.successTitle}>Senha alterada!</Text>
          <Text style={styles.successDescription}>
            {othersSignedOut
              ? 'Sua senha foi alterada com sucesso. Os outros aparelhos conectados à conta vão pedir a senha nova.'
              : 'Sua senha foi alterada com sucesso. Se você usa o app em outros aparelhos, saia e entre de novo neles com a senha nova.'}
          </Text>
          <Pressable
            style={styles.button}
            onPress={() => route.params?.onComplete?.()}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>Continuar</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardShell>
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <Image
            source={require('../../assets/icon.png')}
            style={styles.logo}
            resizeMode="contain"
          />
          <Text style={styles.title}>dosiq</Text>
          <Text style={styles.subtitle}>Nova senha</Text>

          <Text style={styles.description}>
            Escolha uma nova senha para sua conta.
          </Text>

          <View style={styles.passwordContainer}>
            <TextInput
              style={styles.passwordInput}
              placeholder="Nova senha"
              placeholderTextColor={colors.text.muted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
            />
            <Pressable
              style={styles.eyeIcon}
              onPress={() => setShowPassword((v) => !v)}
            >
              {showPassword ? (
                <EyeOff size={20} color={colors.text.muted} />
              ) : (
                <Eye size={20} color={colors.text.muted} />
              )}
            </Pressable>
          </View>

          <View style={styles.passwordContainer}>
            <TextInput
              style={styles.passwordInput}
              placeholder="Confirmar nova senha"
              placeholderTextColor={colors.text.muted}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry={!showConfirm}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
            />
            <Pressable
              style={styles.eyeIcon}
              onPress={() => setShowConfirm((v) => !v)}
            >
              {showConfirm ? (
                <EyeOff size={20} color={colors.text.muted} />
              ) : (
                <Eye size={20} color={colors.text.muted} />
              )}
            </Pressable>
          </View>

          {error && <Text style={styles.error}>{error}</Text>}

          <Pressable
            style={[styles.button, busy && styles.buttonDisabled]}
            onPress={handleSubmit}
            disabled={busy}
            accessibilityRole="button"
          >
            {loading ? (
              <ActivityIndicator color={colors.text.inverse} />
            ) : (
              <Text style={styles.buttonText}>Definir nova senha</Text>
            )}
          </Pressable>

          <Pressable
            style={styles.cancelButton}
            onPress={handleCancel}
            disabled={busy}
            accessibilityRole="button"
          >
            {cancelling ? (
              <ActivityIndicator color={colors.text.secondary} />
            ) : (
              <Text style={styles.cancelText}>Cancelar</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardShell>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg.brand,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing[6],
  },
  logo: {
    width: 80,
    height: 80,
    alignSelf: 'center',
    marginBottom: spacing[2],
  },
  title: {
    fontSize: 40,
    lineHeight: 40,
    color: colors.text.brand,
    marginBottom: spacing[1],
    textAlign: 'center',
    fontFamily: typography.fontFamily.brand,
    letterSpacing: -1,
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: 16,
    color: colors.text.secondary,
    marginBottom: spacing[3],
    textAlign: 'center',
    fontFamily: typography.fontFamily.medium || 'System',
  },
  description: {
    fontSize: 14,
    color: colors.text.secondary,
    marginBottom: spacing[6],
    textAlign: 'center',
    lineHeight: 20,
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg.card,
    borderWidth: 1,
    borderColor: colors.border.default,
    borderRadius: 8,
    marginBottom: spacing[3],
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text.primary,
  },
  eyeIcon: {
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  button: {
    backgroundColor: colors.brand.primary,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: spacing[2],
  },
  cancelButton: {
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing[2],
  },
  cancelText: {
    color: colors.text.secondary,
    fontSize: 16,
    fontFamily: typography.fontFamily.medium || 'System',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: colors.text.inverse,
    fontSize: 16,
    fontWeight: '700',
    fontFamily: typography.fontFamily.bold || 'System',
  },
  error: {
    color: colors.status.error,
    fontSize: 14,
    marginBottom: spacing[2],
    textAlign: 'center',
  },
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing[8],
  },
  successIcon: {
    marginBottom: spacing[4],
  },
  successTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: spacing[2],
    textAlign: 'center',
    fontFamily: typography.fontFamily.bold || 'System',
  },
  successDescription: {
    fontSize: 16,
    color: colors.text.secondary,
    textAlign: 'center',
    lineHeight: 24,
    paddingHorizontal: spacing[2],
    marginBottom: spacing[8],
  },
})
