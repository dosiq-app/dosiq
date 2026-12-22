// authService.js — serviço de autenticação com validação Zod
import { z } from 'zod'
import { logEvent } from '@platform/analytics/productAnalytics'
import { endSession } from '@platform/session/endSession'
import { EVENTS, SURFACES } from '@platform/analytics/analyticsEvents'
import { supabase } from '@platform/supabase/nativeSupabaseClient'
import { clearRecovery } from '@platform/auth/recoveryGate'

const loginCredentialsSchema = z.object({
  email: z.string().email('Email inválido').trim(),
  password: z.string().min(1, 'Senha é obrigatória'),
})

const signupCredentialsSchema = z
  .object({
    email: z.string().email('Email inválido').trim(),
    password: z.string().min(8, 'Senha deve ter no mínimo 8 caracteres'),
    confirmPassword: z.string().min(1, 'Confirmação de senha é obrigatória'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'As senhas não coincidem',
    path: ['confirmPassword'],
  })

const emailSchema = z.object({
  email: z.string().email('Email inválido').trim(),
})

// Spec 123 §Limites de envio: três recusas, três mensagens. Mapeadas pelo `code` do GoTrue e, como
// "60 s" e "teto" dividem o mesmo `code`, pela `message` (fonte: supabase/auth `mail.go`,
// `errors.go`, `middleware.go` — analysis-M.md). Nenhuma varia pela existência da conta (RC-SEC S-3).
export const SEND_LIMIT_MESSAGES = {
  cooldown: 'Acabamos de enviar. Aguarde um minuto e peça de novo.',
  network: 'Muitas tentativas nesta rede agora. Tente de novo em alguns minutos.',
  quota: 'Não conseguimos enviar o e-mail agora. Tente de novo mais tarde.',
} as const

export const OTP_ERROR_MESSAGE = 'Código incorreto ou vencido. Confira os dígitos ou peça um novo.'

// Link e código do cadastro saem do mesmo token: abrir o link (ou um robô de e-mail abri-lo) consome
// o código. O servidor responde igual para código errado, expirado ou já usado; uma mensagem só cobre
// os dois caminhos sem revelar qual ocorreu. Mesmo texto do web.
export const SIGNUP_OTP_ERROR_MESSAGE =
  'Código inválido ou expirado. Confira os dígitos e tente de novo. Se você já abriu o link do e-mail, sua conta está confirmada: volte ao login e entre com seu e-mail e senha.'

function translateSendLimit(authError): string | null {
  const code = authError.code || ''
  const message = authError.message?.toLowerCase() || ''
  if (message.includes('only request this after')) return SEND_LIMIT_MESSAGES.cooldown
  if (code === 'over_request_rate_limit' || message.includes('request rate limit')) return SEND_LIMIT_MESSAGES.network
  if (code === 'over_email_send_rate_limit' || message.includes('rate limit')) return SEND_LIMIT_MESSAGES.quota
  if (message.includes('error sending')) return SEND_LIMIT_MESSAGES.quota
  return null
}

const SEND_CONTEXTS = new Set(['signup', 'send_reset', 'resend'])

function translateAuthError(authError, context = 'login') {
  if (!authError) return null

  const message = authError.message?.toLowerCase() || ''

  // Recusas de envio só fazem sentido onde há envio de e-mail; nos demais fluxos (login, troca de
  // senha, verificação do código) um 429 segue com a mensagem genérica de tentativas (RC6 #965).
  if (SEND_CONTEXTS.has(context)) {
    const sendLimit = translateSendLimit(authError)
    if (sendLimit) return sendLimit
  } else if (authError.code === 'over_request_rate_limit' || message.includes('rate limit')) {
    return 'Muitas tentativas. Tente novamente mais tarde.'
  }

  const errorMappings = [
    { key: 'invalid login credentials', value: 'Email ou senha inválidos' },
    { key: 'user not found', value: 'Usuário não encontrado' },
    { key: 'email not confirmed', value: 'Email não confirmado. Verifique sua caixa de entrada.' },
    { key: 'user already registered', value: 'Email já cadastrado. Faça login.' },
    { key: 'password should be at least', value: 'Senha muito fraca. Use no mínimo 8 caracteres.' },
    { key: 'weak password', value: 'Senha muito fraca. Use no mínimo 8 caracteres.' },
    { key: 'password too long', value: 'Senha muito longa' },
    { key: 'email_not_authenticated', value: 'Email não autenticado' },
    { key: 'different from the old password', value: 'Nova senha deve ser diferente da senha atual.' },
    { key: 'same password', value: 'Nova senha deve ser diferente da senha atual.' },
  ]

  const matched = errorMappings.find((m) => message.includes(m.key))
  if (matched) return matched.value

  const fallbacks = {
    login: 'Erro ao fazer login',
    signup: 'Erro ao criar conta',
    reset: 'Erro ao atualizar senha',
    send_reset: 'Erro ao enviar email de recuperação',
    verify_otp: OTP_ERROR_MESSAGE,
    resend: SEND_LIMIT_MESSAGES.quota,
  }
  return fallbacks[context] || authError.message || 'Erro inesperado'
}

/**
 * Realiza login com email e senha
 */
export async function signInWithEmail(email, password) {
  const validation = loginCredentialsSchema.safeParse({ email, password })

  if (!validation.success) {
    const errorMessage = validation.error.issues[0]?.message || 'Dados inválidos'
    return { success: false, error: errorMessage }
  }

  try {
    const { error: authError } = await supabase.auth.signInWithPassword({
      email: validation.data.email,
      password: validation.data.password,
    })

    if (authError) {
      return { success: false, error: translateAuthError(authError, 'login') }
    }

    return { success: true }
  } catch {
    return { success: false, error: 'Erro inesperado ao fazer login' }
  }
}

/**
 * Universal Link / App Link (UL-S2): em produção, https abre o app se instalado (associatedDomains
 * iOS; Android autoVerify), senão cai no web /auth/callback (detectSessionInUrl auto-completa). Em
 * dev (__DEV__), mantém o scheme dosiq:// — abre o build de dev direto, sem mandar o usuário pro
 * web/banco de produção. dosiq:// segue no allow-list. Usado pelo cadastro, pelo reenvio e pela recuperação de senha:
 * scheme custom não é verificado e outro app pode registrá-lo, então tokens de produção só voltam
 * pelo link https verificado.
 */
function authRedirectUrl(): string {
  return __DEV__ ? 'dosiq://auth/callback' : 'https://dosiq.app/auth/callback'
}

/**
 * Cria nova conta com email e senha
 * Supabase envia email de confirmação após cadastro bem-sucedido
 *
 * Spec 096 B3: o cadastro NÃO carrega mais intenção de consentimento — a autorização de dados de
 * saúde é colhida no fim do onboarding (S1), com sessão, direto pelo RPC. A conta nasce sem A (E1b).
 * `materializeSignupIntent` segue no bootstrap para contas criadas pela web (que ainda carregam a
 * intenção no `user_metadata`).
 */
export async function signUpWithEmail(email, password, confirmPassword) {
  const validation = signupCredentialsSchema.safeParse({ email, password, confirmPassword })

  if (!validation.success) {
    const errorMessage = validation.error.issues[0]?.message || 'Dados inválidos'
    return { success: false, error: errorMessage }
  }

  try {
    const { error: authError } = await supabase.auth.signUp({
      email: validation.data.email,
      password: validation.data.password,
      options: {
        emailRedirectTo: authRedirectUrl(),
      },
    })

    if (authError) {
      return { success: false, error: translateAuthError(authError, 'signup') }
    }

    return { success: true }
  } catch {
    return { success: false, error: 'Erro inesperado ao criar conta' }
  }
}

/**
 * Envia email de recuperação de senha
 * Supabase não revela se o email existe (resposta sempre "success" por segurança)
 */
export async function sendPasswordReset(email) {
  const validation = emailSchema.safeParse({ email })

  if (!validation.success) {
    const errorMessage = validation.error.issues[0]?.message || 'Email inválido'
    return { success: false, error: errorMessage }
  }

  try {
    const { error: authError } = await supabase.auth.resetPasswordForEmail(
      validation.data.email,
      { redirectTo: authRedirectUrl() }
    )

    if (authError) {
      return { success: false, error: translateAuthError(authError, 'send_reset') }
    }

    return { success: true }
  } catch {
    return { success: false, error: 'Erro inesperado ao enviar email de recuperação' }
  }
}

const updatePasswordSchema = z
  .object({
    password: z.string().min(8, 'Senha deve ter no mínimo 8 caracteres'),
    confirmPassword: z.string().min(1, 'Confirmação de senha é obrigatória'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'As senhas não coincidem',
    path: ['confirmPassword'],
  })

export type PasswordRecoveryResult =
  | { success: true; outcome: 'done'; error: null; othersSignedOut: boolean }
  | { success: true; outcome: 'relogin_required'; error: null }
  | { success: false; outcome: null; error: string }

/**
 * Troca a senha a partir da sessão aberta pelo link/código de recuperação.
 *
 * Ordem obrigatória: `updateUser` → `signInWithPassword` com a senha nova → `signOut('others')`.
 * O novo login cria uma sessão própria; o `others` revoga a sessão do link E as dos outros aparelhos.
 * Se o novo login falhar, a sessão do link é encerrada aqui (nunca seguir nela) e a pessoa entra
 * com a senha nova. A senha só existe nos argumentos: nunca vai a log, storage ou analytics.
 */
export const PASSWORD_CHANGED_LEAVE_FAILED =
  'Sua senha foi alterada, mas não foi possível sair agora. Toque em Cancelar e entre com a senha nova.'

export async function completePasswordRecovery(newPassword, confirmPassword): Promise<PasswordRecoveryResult> {
  const validation = updatePasswordSchema.safeParse({ password: newPassword, confirmPassword })
  if (!validation.success) {
    return { success: false, outcome: null, error: validation.error.issues[0]?.message || 'Dados inválidos' }
  }
  const password = validation.data.password

  let email: string
  try {
    const { data: userData, error: userError } = await supabase.auth.getUser()
    const userEmail = userData?.user?.email
    if (userError || !userEmail) {
      return { success: false, outcome: null, error: 'Sessão expirada. Peça um novo link de recuperação.' }
    }
    email = userEmail

    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (updateError) {
      return { success: false, outcome: null, error: translateAuthError(updateError, 'reset') }
    }
  } catch {
    return { success: false, outcome: null, error: 'Erro inesperado ao atualizar senha' }
  }

  // Daqui em diante a senha já mudou no servidor: nenhuma falha pode virar "erro na troca".
  let signedIn = false
  try {
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    signedIn = !signInError
  } catch {
    signedIn = false
  }
  if (!signedIn) {
    if (await leaveRecoverySession()) return { success: true, outcome: 'relogin_required', error: null }
    return { success: false, outcome: null, error: PASSWORD_CHANGED_LEAVE_FAILED }
  }

  let othersSignedOut = false
  try {
    const { error: othersError } = await supabase.auth.signOut({ scope: 'others' })
    othersSignedOut = !othersError
    if (othersError && __DEV__) {
      console.error('Falha ao encerrar outras sessões após trocar a senha:', othersError.code ?? 'unknown')
    }
  } catch (err) {
    if (__DEV__) console.error('Falha ao encerrar outras sessões após trocar a senha:', err)
  }
  return { success: true, outcome: 'done', error: null, othersSignedOut }
}

/**
 * Encerra a sessão do link ANTES de desligar o gate: com o gate desligado e a sessão ainda viva,
 * o app logado montaria sobre ela. Se o encerramento falhar, o gate fica ligado.
 */
async function leaveRecoverySession(): Promise<boolean> {
  try {
    const result = await endSession('logout')
    if (!result.success) return false
  } catch {
    return false
  }
  await clearRecovery()
  return true
}

/**
 * Troca a senha de quem está logado normalmente (Configurações).
 */
export async function updatePassword(newPassword, confirmPassword) {
  const validation = updatePasswordSchema.safeParse({
    password: newPassword,
    confirmPassword,
  })

  if (!validation.success) {
    const errorMessage = validation.error.issues[0]?.message || 'Dados inválidos'
    return { success: false, error: errorMessage }
  }

  try {
    const { error: authError } = await supabase.auth.updateUser({
      password: validation.data.password,
    })

    if (authError) {
      return { success: false, error: translateAuthError(authError, 'reset') }
    }

    return { success: true }
  } catch {
    return { success: false, error: 'Erro inesperado ao atualizar senha' }
  }
}

/** Desiste da recuperação: sai só deste aparelho e apaga o marcador. */
export async function cancelPasswordRecovery(): Promise<{ success: boolean }> {
  return { success: await leaveRecoverySession() }
}

/**
 * Revalida a senha do usuário autenticado (re-autenticação para ações
 * destrutivas, ex: excluir conta). Supabase não expõe "verificar senha" puro;
 * usamos signInWithPassword com o email da sessão atual — senha errada retorna
 * erro e nada muda; senha certa apenas renova a sessão do mesmo usuário.
 * @param {string} password
 * @returns {Promise<{success: boolean, error: string|null}>}
 */
export async function verifyPassword(password) {
  if (!password) {
    return { success: false, error: 'Digite sua senha' }
  }
  try {
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user?.email) {
      return { success: false, error: 'Sessão expirada. Faça login novamente.' }
    }
    const { error: authError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password,
    })
    if (authError) {
      // Mensagem genérica: não confirmar se o erro é senha vs outro motivo.
      return { success: false, error: 'Senha incorreta' }
    }
    return { success: true, error: null }
  } catch {
    return { success: false, error: 'Erro ao verificar senha' }
  }
}

/**
 * Faz logout do usuário
 */
export async function signOut() {
  // Spec 091: casca do encerramento único (`endSession`) — mesma ordem e mesma limpeza por
  // allowlist do `logoutUser`. Antes este caminho só fazia `resetUser()` e deixava todo o
  // armazenamento local da pessoa para a próxima conta (RC3 E-1).
  try {
    const { success } = await endSession('logout')
    return { success }
  } catch (err) {
    console.error('Erro inesperado ao fazer logout:', err)
    return { success: false }
  }
}

/**
 * Valida o código OTP numérico enviado por e-mail
 */
export async function verifyOtpWithEmail(email, token, type: any = 'signup') {
  // Spec 123 E-7: regra única do código, aqui — 8 dígitos (o mesmo tamanho para cadastro e
  // recuperação: o GoTrue usa `Mailer.OtpLength` em todo e-mail). A tela só habilita o botão.
  const tokenClean = typeof token === 'string' ? token.trim() : ''
  if (!/^\d{8}$/.test(tokenClean)) {
    return { success: false, error: 'O código tem 8 dígitos.' }
  }

  try {
    const { data, error: authError } = await supabase.auth.verifyOtp({
      email,
      token: tokenClean,
      type,
    })

    if (authError) {
      const sendLimit = translateSendLimit(authError)
      if (type === 'signup' && !sendLimit) return { success: false, error: SIGNUP_OTP_ERROR_MESSAGE }
      return { success: false, error: translateAuthError(authError, 'verify_otp') }
    }

    // 065 US5: a conta só EXISTE aqui. O `signUp` responde sucesso até para e-mail já cadastrado
    // (o Supabase não revela), então emitir lá contaria cadastro que não aconteceu. `recovery`
    // também passa por esta função e não é cadastro.
    if (type === 'signup') await logEvent(EVENTS.SIGNUP, { method: 'email', surface: SURFACES.MOBILE })

    return { success: true, data }
  } catch {
    return { success: false, error: 'Erro inesperado ao validar código' }
  }
}

/**
 * Reenvia o e-mail de confirmação do cadastro (spec 123 FR-005). O servidor responde igual para
 * endereço inexistente, já confirmado ou não confirmado (`resend.go`): a tela não vira oráculo.
 */
export async function resendSignupConfirmation(email) {
  const validation = emailSchema.safeParse({ email })
  if (!validation.success) {
    return { success: false, error: validation.error.issues[0]?.message || 'Email inválido' }
  }

  try {
    const { error: authError } = await supabase.auth.resend({
      type: 'signup',
      email: validation.data.email,
      options: { emailRedirectTo: authRedirectUrl() },
    })
    if (authError) {
      return { success: false, error: translateAuthError(authError, 'resend') }
    }
    return { success: true }
  } catch {
    return { success: false, error: SEND_LIMIT_MESSAGES.quota }
  }
}

export default { resendSignupConfirmation, signInWithEmail, signUpWithEmail, sendPasswordReset, updatePassword, completePasswordRecovery, cancelPasswordRecovery, verifyOtpWithEmail, signOut }
