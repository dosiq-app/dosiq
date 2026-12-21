import { useState, type CSSProperties } from 'react'
import PasswordField from '@shared/components/ui/PasswordField'
import { cancelPasswordRecovery, completePasswordRecovery } from '@shared/utils/supabase'

// Mensagem por código do Supabase Auth (AuthApiError.code); desconhecido cai no genérico
export function resetPasswordErrorMessage(error: { code?: string } | null | undefined): string {
  switch (error?.code) {
    case 'same_password':
      return 'A nova senha precisa ser diferente da senha atual.'
    case 'weak_password':
      return 'Senha fraca. Use uma senha mais longa, misturando letras, números e símbolos.'
    case 'session_not_found':
    case 'session_expired':
    case 'refresh_token_not_found':
    case 'otp_expired':
      return 'Seu link de recuperação expirou. Solicite um novo link.'
    default:
      return 'Não foi possível atualizar a senha. Tente de novo.'
  }
}

type ResetPasswordViewProps = {
  email: string
  onComplete: () => void
  onReloginRequired?: () => void
}

export default function ResetPasswordView({ email, onComplete, onReloginRequired }: ResetPasswordViewProps) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)

    if (password.length < 8) {
      setError('Senha deve ter no mínimo 8 caracteres')
      return
    }
    if (password !== confirmPassword) {
      setError('As senhas não coincidem')
      return
    }

    setLoading(true)
    try {
      const result = await completePasswordRecovery(email, password)
      if (result === 'relogin_required') {
        onReloginRequired?.()
        return
      }
      setSuccess(true)
    } catch (updateError) {
      setError(resetPasswordErrorMessage(updateError as { code?: string }))
    } finally {
      setLoading(false)
    }
  }

  async function handleCancel() {
    setError(null)
    setLoading(true)
    try {
      await cancelPasswordRecovery()
    } catch {
      setError('Não foi possível cancelar. Tente de novo.')
      setLoading(false)
    }
  }

  if (success) {
    return (
      <div style={styles.container}>
        <div style={styles.card}>
          <div style={styles.iconWrap}>✓</div>
          <h2 style={styles.title}>Senha alterada!</h2>
          <p style={styles.desc}>Sua senha foi redefinida com sucesso.</p>
          <button style={styles.btn} onClick={onComplete}>Continuar</button>
        </div>
      </div>
    )
  }

  return (
    <div style={styles.container}>
      <div style={styles.card}>
        <h2 style={styles.title}>Nova senha</h2>
        <p style={styles.desc}>Escolha uma senha segura para sua conta.</p>
        <form onSubmit={handleSubmit}>
          <PasswordField
            placeholder="Nova senha (mínimo 8 caracteres)"
            aria-label="Nova senha"
            autoComplete="new-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            style={styles.field}
            inputStyle={styles.input}
            disabled={loading}
          />
          <PasswordField
            placeholder="Confirmar nova senha"
            aria-label="Confirmar nova senha"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            style={styles.field}
            inputStyle={styles.input}
            disabled={loading}
          />
          {error && <p style={styles.error} role="alert">{error}</p>}
          <button type="submit" style={styles.btn} disabled={loading}>
            {loading ? 'Salvando...' : 'Salvar nova senha'}
          </button>
          <button type="button" style={styles.cancelBtn} onClick={handleCancel} disabled={loading}>
            Cancelar
          </button>
        </form>
      </div>
    </div>
  )
}

const styles: Record<string, CSSProperties> = {
  container: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
  },
  card: {
    background: 'var(--color-surface)',
    borderRadius: '16px',
    padding: '40px 32px',
    maxWidth: '400px',
    width: '100%',
    boxShadow: '0 4px 24px rgba(0,0,0,0.08)',
    textAlign: 'center',
  },
  iconWrap: {
    width: '64px',
    height: '64px',
    borderRadius: '50%',
    background: 'var(--color-primary-subtle, #e6f4f1)',
    color: 'var(--color-primary, #006A5E)',
    fontSize: '28px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 20px',
  },
  title: {
    fontSize: '22px',
    fontWeight: '700',
    color: 'var(--color-text-primary)',
    marginBottom: '8px',
  },
  desc: {
    fontSize: '14px',
    color: 'var(--color-text-secondary)',
    marginBottom: '24px',
    lineHeight: '1.5',
  },
  field: {
    marginBottom: '12px',
  },
  input: {
    width: '100%',
    padding: '12px 16px',
    borderRadius: '8px',
    border: '1px solid var(--color-border)',
    fontSize: '15px',
    background: 'var(--color-surface-elevated, #fff)',
    color: 'var(--color-text-primary)',
    boxSizing: 'border-box',
  },
  error: {
    color: 'var(--color-error, #dc2626)',
    fontSize: '13px',
    marginBottom: '12px',
  },
  btn: {
    width: '100%',
    padding: '14px',
    background: 'var(--color-primary, #006A5E)',
    color: '#fff',
    border: 'none',
    borderRadius: '10px',
    fontSize: '16px',
    fontWeight: '600',
    cursor: 'pointer',
    marginTop: '4px',
  },
  cancelBtn: {
    width: '100%',
    padding: '12px',
    background: 'transparent',
    color: 'var(--color-text-secondary)',
    border: 'none',
    fontSize: '15px',
    cursor: 'pointer',
    marginTop: '8px',
  },
}
