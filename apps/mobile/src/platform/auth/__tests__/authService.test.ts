// authService.test.js — testes unitários para signUpWithEmail e sendPasswordReset
import { jest } from '@jest/globals'

jest.mock('@platform/supabase/nativeSupabaseClient', () => ({
  supabase: {
    auth: {
      signInWithPassword: jest.fn(),
      signUp: jest.fn(),
      resetPasswordForEmail: jest.fn(),
      resend: jest.fn(),
      verifyOtp: jest.fn(),
      signOut: jest.fn(),
      getUser: jest.fn(),
      updateUser: jest.fn(),
    },
  },
}))

import type {
  AuthError,
  User,
  AuthTokenResponsePassword,
  AuthResponse,
} from '@supabase/supabase-js'
import { supabase } from '@platform/supabase/nativeSupabaseClient'
import {
  signInWithEmail, signUpWithEmail, sendPasswordReset, signOut,
  resendSignupConfirmation, verifyOtpWithEmail, SEND_LIMIT_MESSAGES, OTP_ERROR_MESSAGE,
  SIGNUP_OTP_ERROR_MESSAGE, completePasswordRecovery, cancelPasswordRecovery, updatePassword, PASSWORD_CHANGED_LEAVE_FAILED,
} from '../authService'
import { isRecoveryActive, setRecoveryActive } from '../recoveryGate'

const mockedAuth = supabase.auth as jest.Mocked<typeof supabase.auth>

describe('authService', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  describe('signInWithEmail', () => {
    it('retorna erro quando email é inválido', async () => {
      const result = await signInWithEmail('email-invalido', 'senha123')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Email inválido')
    })

    it('retorna erro quando senha está vazia', async () => {
      const result = await signInWithEmail('test@example.com', '')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Senha é obrigatória')
    })

    it('retorna erro traduzido para credenciais inválidas', async () => {
      mockedAuth.signInWithPassword.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'Invalid login credentials' } as AuthError,
      } as AuthTokenResponsePassword)
      const result = await signInWithEmail('test@example.com', 'senhaerrada')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Email ou senha inválidos')
    })

    it('retorna success em login bem-sucedido', async () => {
      mockedAuth.signInWithPassword.mockResolvedValue({
        data: { user: { id: 'user-123' } as User, session: {} },
        error: null,
      } as AuthTokenResponsePassword)
      const result = await signInWithEmail('test@example.com', 'Senha123!')
      expect(result.success).toBe(true)
      expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({
        email: 'test@example.com',
        password: 'Senha123!',
      })
    })

    it('trata erro de rede inesperado com fallback', async () => {
      mockedAuth.signInWithPassword.mockRejectedValue(new Error('Network error'))
      const result = await signInWithEmail('test@example.com', 'Senha123!')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Erro inesperado ao fazer login')
    })

    it.each([
      ['request rate limit', { code: 'over_request_rate_limit', status: 429, message: 'Request rate limit reached' }],
      ['email rate limit', { code: 'over_email_send_rate_limit', status: 429, message: 'email rate limit exceeded' }],
    ])('login com 429 (%s) não fala em envio de e-mail (RC6 #965)', async (_label, authError) => {
      mockedAuth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: authError } as any)
      const result = await signInWithEmail('test@example.com', 'Senha123!')
      expect(result.error).toBe('Muitas tentativas. Tente novamente mais tarde.')
      expect(Object.values(SEND_LIMIT_MESSAGES)).not.toContain(result.error)
    })
  })

  describe('signUpWithEmail', () => {
    it('retorna erro quando email é inválido', async () => {
      const result = await signUpWithEmail('email-invalido', 'Senha123!', 'Senha123!')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Email inválido')
    })

    it('retorna erro quando senha tem menos de 8 caracteres', async () => {
      const result = await signUpWithEmail('test@example.com', 'curta', 'curta')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Senha deve ter no mínimo 8 caracteres')
    })

    it('retorna erro quando confirmação de senha é vazia', async () => {
      const result = await signUpWithEmail('test@example.com', 'Senha123!', '')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Confirmação de senha é obrigatória')
    })

    it('retorna erro quando senhas não coincidem', async () => {
      const result = await signUpWithEmail('test@example.com', 'Senha123!', 'SenhaDiferente!')
      expect(result.success).toBe(false)
      expect(result.error).toBe('As senhas não coincidem')
    })

    // 096 B3 — o cadastro não carrega mais consentimento: A é colhido no fim do onboarding (S1), com
    // sessão, pelo RPC. Conta nasce sem A (E1b) e sem intenção no user_metadata.
    it('cria a conta sem intenção de consentimento no user_metadata', async () => {
      mockedAuth.signUp.mockResolvedValue({
        data: { user: { id: 'user-1', email: 'novo@example.com' } as User, session: {} },
        error: null,
      } as AuthResponse)

      const result = await signUpWithEmail('novo@example.com', 'Senha123!', 'Senha123!')

      expect(result.success).toBe(true)
      const options = mockedAuth.signUp.mock.calls[0][0].options as { data?: unknown }
      expect(options.data).toBeUndefined()
    })

    it('retorna erro PT-BR quando email já está cadastrado', async () => {
      mockedAuth.signUp.mockResolvedValue({
        data: { user: null, session: null },
        error: { message: 'User already registered' } as AuthError,
      } as AuthResponse)
      const result = await signUpWithEmail('test@example.com', 'Senha123!', 'Senha123!')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Email já cadastrado. Faça login.')
    })

    it('em produção usa emailRedirectTo https (Universal Link)', async () => {
      const prevDev = (global as unknown as { __DEV__: boolean }).__DEV__;
      (global as unknown as { __DEV__: boolean }).__DEV__ = false
      try {
        mockedAuth.signUp.mockResolvedValue({
          data: { user: { id: 'user-456', email: 'novo@example.com' } as User, session: {} },
          error: null,
        } as AuthResponse)
        const result = await signUpWithEmail('novo@example.com', 'Senha123!', 'Senha123!')
        expect(result.success).toBe(true)
        expect(supabase.auth.signUp).toHaveBeenCalledWith({
          email: 'novo@example.com',
          password: 'Senha123!',
          options: expect.objectContaining({ emailRedirectTo: 'https://dosiq.app/auth/callback' }),
        })
      } finally {
        (global as unknown as { __DEV__: boolean }).__DEV__ = prevDev
      }
    })

    it('em dev usa o scheme dosiq:// (abre build de dev direto)', async () => {
      const prevDev = (global as unknown as { __DEV__: boolean }).__DEV__;
      (global as unknown as { __DEV__: boolean }).__DEV__ = true
      try {
        mockedAuth.signUp.mockResolvedValue({
          data: { user: { id: 'user-789', email: 'dev@example.com' } as User, session: {} },
          error: null,
        } as AuthResponse)
        await signUpWithEmail('dev@example.com', 'Senha123!', 'Senha123!')
        expect(supabase.auth.signUp).toHaveBeenCalledWith({
          email: 'dev@example.com',
          password: 'Senha123!',
          options: expect.objectContaining({ emailRedirectTo: 'dosiq://auth/callback' }),
        })
      } finally {
        (global as unknown as { __DEV__: boolean }).__DEV__ = prevDev
      }
    })

    it('trata erro de rede inesperado com fallback', async () => {
      mockedAuth.signUp.mockRejectedValue(new Error('Network error'))
      const result = await signUpWithEmail('test@example.com', 'Senha123!', 'Senha123!')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Erro inesperado ao criar conta')
    })
  })

  describe('sendPasswordReset', () => {
    it('retorna erro quando email é inválido', async () => {
      const result = await sendPasswordReset('email-invalido')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Email inválido')
    })

    it('retorna success após envio de reset (Supabase não revela se email existe)', async () => {
      mockedAuth.resetPasswordForEmail.mockResolvedValue({
        data: {},
        error: null,
      })
      const result = await sendPasswordReset('test@example.com')
      expect(result.success).toBe(true)
      expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith(
        'test@example.com',
        { redirectTo: 'dosiq://auth/callback' }
      )
    })

    it('fora de dev o link volta pelo https verificado, nunca pelo scheme custom', async () => {
      const g = globalThis as unknown as { __DEV__: boolean }
      const prev = g.__DEV__
      g.__DEV__ = false
      try {
        mockedAuth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null })
        await sendPasswordReset('test@example.com')
        expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith(
          'test@example.com',
          { redirectTo: 'https://dosiq.app/auth/callback' }
        )
      } finally {
        g.__DEV__ = prev
      }
    })

    it('retorna erro traduzido para rate limit', async () => {
      mockedAuth.resetPasswordForEmail.mockResolvedValue({
        data: null,
        error: { message: 'rate limit exceeded' } as AuthError,
      })
      const result = await sendPasswordReset('test@example.com')
      expect(result.success).toBe(false)
      expect(result.error).toBe(SEND_LIMIT_MESSAGES.quota)
    })

    it('trata erro de rede inesperado com fallback', async () => {
      mockedAuth.resetPasswordForEmail.mockRejectedValue(new Error('Network error'))
      const result = await sendPasswordReset('test@example.com')
      expect(result.success).toBe(false)
      expect(result.error).toBe('Erro inesperado ao enviar email de recuperação')
    })
  })

  describe('signOut', () => {
    it('retorna success em logout bem-sucedido', async () => {
      mockedAuth.signOut.mockResolvedValue({ error: null })
      const result = await signOut()
      expect(result.success).toBe(true)
    })

    it('retorna failure quando Supabase retorna erro', async () => {
      mockedAuth.signOut.mockResolvedValue({
        error: { message: 'Logout failed' } as AuthError,
      })
      const result = await signOut()
      expect(result.success).toBe(false)
    })

    it('trata exceção inesperada', async () => {
      mockedAuth.signOut.mockRejectedValue(new Error('Network error'))
      const result = await signOut()
      expect(result.success).toBe(false)
    })
  })
  // Spec 123 (PO-123-3, PO-SEC-3): recusas do GoTrue por causa — analysis-M.md.
  describe('resendSignupConfirmation', () => {
    const cases: Array<[string, Partial<AuthError>, string]> = [
      ['60 s do mesmo endereço', { code: 'over_email_send_rate_limit', status: 429, message: 'For security purposes, you can only request this after 42 seconds.' }, SEND_LIMIT_MESSAGES.cooldown],
      ['teto de e-mails do projeto', { code: 'over_email_send_rate_limit', status: 429, message: 'email rate limit exceeded' }, SEND_LIMIT_MESSAGES.quota],
      ['limite por IP', { code: 'over_request_rate_limit', status: 429, message: 'Request rate limit reached' }, SEND_LIMIT_MESSAGES.network],
      ['SMTP falhou', { status: 500, message: 'Error sending confirmation email' }, SEND_LIMIT_MESSAGES.quota],
      ['erro desconhecido', { status: 400, message: 'algo novo' }, SEND_LIMIT_MESSAGES.quota],
    ]

    it.each(cases)('%s ⇒ mensagem própria', async (_label, error, expected) => {
      mockedAuth.resend.mockResolvedValue({ data: { user: null, session: null }, error: error as AuthError })
      const result = await resendSignupConfirmation('fulano@example.com')
      expect(result).toEqual({ success: false, error: expected })
    })

    it('sucesso usa o mesmo redirect do cadastro', async () => {
      const prevDev = (global as unknown as { __DEV__: boolean }).__DEV__;
      (global as unknown as { __DEV__: boolean }).__DEV__ = false
      try {
        mockedAuth.resend.mockResolvedValue({ data: { user: null, session: null }, error: null })
        const result = await resendSignupConfirmation('fulano@example.com')
        expect(result).toEqual({ success: true })
        expect(supabase.auth.resend).toHaveBeenCalledWith({
          type: 'signup',
          email: 'fulano@example.com',
          options: { emailRedirectTo: 'https://dosiq.app/auth/callback' },
        })
      } finally {
        (global as unknown as { __DEV__: boolean }).__DEV__ = prevDev
      }
    })

    it('exceção de rede ⇒ mensagem do teto, sem lançar', async () => {
      mockedAuth.resend.mockRejectedValue(new Error('offline'))
      expect(await resendSignupConfirmation('fulano@example.com')).toEqual({ success: false, error: SEND_LIMIT_MESSAGES.quota })
    })
  })

  describe('verifyOtpWithEmail (E-7: só 8 dígitos)', () => {
    it.each(['123456', '1234567', '123456789', 'abcdefgh', ''])('%j é recusado sem chamar o servidor', async (code) => {
      const result = await verifyOtpWithEmail('fulano@example.com', code, 'signup')
      expect(result.success).toBe(false)
      expect(supabase.auth.verifyOtp).not.toHaveBeenCalled()
    })

    it('cadastro: código errado, vencido ou já usado ⇒ mensagem única que cobre o link já aberto', async () => {
      mockedAuth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { message: 'Token has expired or is invalid', code: 'otp_expired' } as AuthError })
      const result = await verifyOtpWithEmail('fulano@example.com', '19971511', 'signup')
      expect(result).toEqual({ success: false, error: SIGNUP_OTP_ERROR_MESSAGE })
    })

    it('recuperação: recusa do código mantém a mensagem curta', async () => {
      mockedAuth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { message: 'Token has expired or is invalid', code: 'otp_expired' } as AuthError })
      const result = await verifyOtpWithEmail('fulano@example.com', '19971511', 'recovery')
      expect(result).toEqual({ success: false, error: OTP_ERROR_MESSAGE })
    })

    it('cadastro: limite de envio não vira mensagem de código', async () => {
      mockedAuth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { message: 'rate limit exceeded' } as AuthError })
      const result = await verifyOtpWithEmail('fulano@example.com', '19971511', 'signup')
      expect(result.success).toBe(false)
      expect(result.error).not.toBe(SIGNUP_OTP_ERROR_MESSAGE)
    })

    it('limite identificado só pelo code vira mensagem de tentativas', async () => {
      mockedAuth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { message: 'Too many requests', code: 'over_request_rate_limit' } as AuthError })
      const result = await verifyOtpWithEmail('fulano@example.com', '19971511', 'signup')
      expect(result.error).toBe('Muitas tentativas. Tente novamente mais tarde.')
    })
  })

  describe('completePasswordRecovery', () => {
    const user = { data: { user: { id: 'u-1', email: 'a@b.com' } as User }, error: null }

    beforeEach(() => {
      setRecoveryActive(true)
      mockedAuth.getUser.mockResolvedValue(user as never)
      mockedAuth.updateUser.mockResolvedValue({ data: { user: null }, error: null } as never)
      mockedAuth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: null } as never)
      mockedAuth.signOut.mockResolvedValue({ error: null })
    })

    afterEach(() => setRecoveryActive(false))

    it('ordem: troca → novo login com a senha nova → encerra as outras sessões', async () => {
      const result = await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(result).toEqual({ success: true, outcome: 'done', error: null, othersSignedOut: true })
      expect(mockedAuth.updateUser).toHaveBeenCalledWith({ password: 'novaSenha1' })
      expect(mockedAuth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.com', password: 'novaSenha1' })
      expect(mockedAuth.signOut).toHaveBeenCalledWith({ scope: 'others' })
      const order = [
        mockedAuth.updateUser.mock.invocationCallOrder[0],
        mockedAuth.signInWithPassword.mock.invocationCallOrder[0],
        mockedAuth.signOut.mock.invocationCallOrder[0],
      ]
      expect(order).toEqual([...order].sort((a, b) => a - b))
      expect(mockedAuth.signOut).not.toHaveBeenCalledWith()
    })

    it('senhas diferentes ou curtas não chamam o servidor', async () => {
      expect((await completePasswordRecovery('novaSenha1', 'outra')).success).toBe(false)
      expect((await completePasswordRecovery('curta', 'curta')).success).toBe(false)
      expect(mockedAuth.updateUser).not.toHaveBeenCalled()
    })

    it('sem e-mail na sessão não troca nada', async () => {
      mockedAuth.getUser.mockResolvedValue({ data: { user: null }, error: null } as never)
      const result = await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(result.success).toBe(false)
      expect(mockedAuth.updateUser).not.toHaveBeenCalled()
    })

    it('erro na troca: continua na recuperação, sem novo login', async () => {
      mockedAuth.updateUser.mockResolvedValue({ data: { user: null }, error: { message: 'New password should be different' } as AuthError } as never)
      const result = await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(result.success).toBe(false)
      expect(mockedAuth.signInWithPassword).not.toHaveBeenCalled()
      expect(isRecoveryActive()).toBe(true)
    })

    it('novo login falha: encerra a sessão do link só neste aparelho e pede login', async () => {
      mockedAuth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: 'x' } as AuthError } as never)
      const result = await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(result).toEqual({ success: true, outcome: 'relogin_required', error: null })
      expect(mockedAuth.signOut).toHaveBeenCalledWith({ scope: 'local' })
      expect(mockedAuth.signOut).not.toHaveBeenCalledWith({ scope: 'others' })
      expect(isRecoveryActive()).toBe(false)
    })

    it('novo login lança exceção: senha já trocada ⇒ pede login, não reporta erro', async () => {
      mockedAuth.signInWithPassword.mockRejectedValue(new Error('storage'))
      const result = await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(result).toEqual({ success: true, outcome: 'relogin_required', error: null })
      expect(mockedAuth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    })

    it('gate só desliga depois que a sessão do link encerra', async () => {
      mockedAuth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: 'x' } as AuthError } as never)
      let gateDuringSignOut: boolean | null = null
      mockedAuth.signOut.mockImplementation(async () => {
        gateDuringSignOut = isRecoveryActive()
        return { error: null }
      })
      await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(gateDuringSignOut).toBe(true)
      expect(isRecoveryActive()).toBe(false)
    })

    it('novo login falha e a saída também: avisa que a senha mudou, gate segue ligado', async () => {
      mockedAuth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { message: 'x' } as AuthError } as never)
      mockedAuth.signOut.mockResolvedValue({ error: { message: 'x', code: 'unexpected' } as AuthError })
      const result = await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(result).toEqual({ success: false, outcome: null, error: PASSWORD_CHANGED_LEAVE_FAILED })
      expect(isRecoveryActive()).toBe(true)
    })

    it('encerrar as outras sessões lança exceção: troca segue concluída', async () => {
      mockedAuth.signOut.mockRejectedValue(new Error('net'))
      const result = await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(result).toEqual({ success: true, outcome: 'done', error: null, othersSignedOut: false })
    })

    it('falha ao encerrar as outras sessões não desfaz a troca', async () => {
      mockedAuth.signOut.mockResolvedValue({ error: { message: 'x', code: 'unexpected' } as AuthError })
      const result = await completePasswordRecovery('novaSenha1', 'novaSenha1')
      expect(result).toEqual({ success: true, outcome: 'done', error: null, othersSignedOut: false })
    })
  })

  describe('cancelPasswordRecovery', () => {
    it('sai só deste aparelho e desliga a recuperação', async () => {
      setRecoveryActive(true)
      mockedAuth.signOut.mockResolvedValue({ error: null })
      expect(await cancelPasswordRecovery()).toEqual({ success: true })
      expect(mockedAuth.signOut).toHaveBeenCalledWith({ scope: 'local' })
      expect(isRecoveryActive()).toBe(false)
    })

    it('saída falha: gate continua ligado e devolve falha', async () => {
      setRecoveryActive(true)
      mockedAuth.signOut.mockResolvedValue({ error: { message: 'x', code: 'unexpected' } as AuthError })
      expect(await cancelPasswordRecovery()).toEqual({ success: false })
      expect(isRecoveryActive()).toBe(true)
      setRecoveryActive(false)
    })
  })

  describe('updatePassword (Configurações)', () => {
    it('segue só trocando a senha, sem novo login nem encerrar sessões', async () => {
      mockedAuth.updateUser.mockResolvedValue({ data: { user: null }, error: null } as never)
      const result = await updatePassword('novaSenha1', 'novaSenha1')
      expect(result).toEqual({ success: true })
      expect(mockedAuth.signInWithPassword).not.toHaveBeenCalled()
      expect(mockedAuth.signOut).not.toHaveBeenCalled()
    })
  })
})
