// AuthSignupConsent.test.tsx — signup web `dq4a` (spec 096 T051, PO-13/PO-UX-1).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const { signUpMock, verifyOtpMock } = vi.hoisted(() => ({
  signUpMock: vi.fn().mockResolvedValue({}),
  verifyOtpMock: vi.fn(),
}))
vi.mock('@shared/utils/supabase', () => ({
  signIn: vi.fn(), signUp: signUpMock, sendPasswordReset: vi.fn(), verifyOtp: verifyOtpMock, captureDeviceTimezone: vi.fn(),
}))
vi.mock('@dashboard/services/analyticsService', () => ({ analyticsService: { track: vi.fn() } }))

import { HEALTH_CONSENT_COPY, TRANSFER_CONSENT_COPY } from '@dosiq/core'
import Auth from '../Auth'
import { SIGNUP_OTP_ERROR_MESSAGE } from '../signupOtpErrorMessage'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'secret123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
}

describe('Auth — signup v0.4', () => {
  it('caixas A e B desmarcadas + rodapé de termos v0.4', () => {
    render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByLabelText(HEALTH_CONSENT_COPY.label)).not.toBeChecked()
    expect(screen.getByLabelText(TRANSFER_CONSENT_COPY.label)).not.toBeChecked()
    expect(screen.getByText(/Ao criar a conta, você aceita os/).textContent).toContain('(v0.4)')
  })

  it('🔴 sem A ⇒ não cria conta, erro com foco na caixa', () => {
    render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fillAndSubmit()
    expect(signUpMock).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Marque a autorização de dados de saúde para criar a conta.')
    expect(document.activeElement).toBe(screen.getByLabelText(HEALTH_CONSENT_COPY.label))
  })

  it('A sem B ⇒ cria conta (B nunca é condição — guarda 4)', async () => {
    render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByLabelText(HEALTH_CONSENT_COPY.label))
    fillAndSubmit()
    await waitFor(() => expect(signUpMock).toHaveBeenCalledWith('a@b.com', 'secret123', { healthConsent: true, transferConsent: false }))
  })

  it('A + B ⇒ intenção de B viaja no signup', async () => {
    render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByLabelText(HEALTH_CONSENT_COPY.label))
    fireEvent.click(screen.getByLabelText(TRANSFER_CONSENT_COPY.label))
    fillAndSubmit()
    await waitFor(() => expect(signUpMock).toHaveBeenCalledWith('a@b.com', 'secret123', { healthConsent: true, transferConsent: true }))
  })
})

describe('código do cadastro (spec 144, FR-009)', () => {
  it.each([{ code: 'otp_expired' }, { code: 'invalid_credentials' }])('mesma mensagem para qualquer recusa do código (%o) — não revela qual', async (err) => {
    verifyOtpMock.mockRejectedValueOnce(err)
    render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByLabelText(HEALTH_CONSENT_COPY.label))
    fillAndSubmit()
    await screen.findByText(/Conta criada!/)
    fireEvent.change(screen.getByLabelText('Código de Confirmação'), { target: { value: '12345678' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e entrar' }))
    expect(await screen.findByText(SIGNUP_OTP_ERROR_MESSAGE)).toBeInTheDocument()
  })

  it('erro do código apaga o aviso verde de conta criada (uma mensagem só)', async () => {
    verifyOtpMock.mockRejectedValueOnce({ code: 'otp_expired' })
    render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByLabelText(HEALTH_CONSENT_COPY.label))
    fillAndSubmit()
    await screen.findByText(/Conta criada!/)
    fireEvent.change(screen.getByLabelText('Código de Confirmação'), { target: { value: '12345678' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e entrar' }))
    await screen.findByText(SIGNUP_OTP_ERROR_MESSAGE)
    expect(screen.queryByText(/Conta criada!/)).toBeNull()
  })
})

describe('ver/ocultar senha (spec 144)', () => {
  it.each([[false, 'cadastro'], [true, 'login']])('campo de senha tem o olho (defaultLogin=%s, %s)', (defaultLogin) => {
    render(<Auth defaultLogin={defaultLogin} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByLabelText('Senha')).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }))
    expect(screen.getByLabelText('Senha')).toHaveAttribute('type', 'text')
  })
})
