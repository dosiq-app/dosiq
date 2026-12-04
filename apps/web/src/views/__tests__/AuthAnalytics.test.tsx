// AuthAnalytics.test.tsx — etapas do funil de Auth no Vercel Web Analytics (spec 137, FR-007).
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const { signUpMock, resetMock, trackStepMock } = vi.hoisted(() => ({
  signUpMock: vi.fn().mockResolvedValue({}),
  resetMock: vi.fn().mockResolvedValue({}),
  trackStepMock: vi.fn(),
}))
vi.mock('@shared/utils/supabase', () => ({
  signIn: vi.fn(), signUp: signUpMock, sendPasswordReset: resetMock, verifyOtp: vi.fn(), captureDeviceTimezone: vi.fn(),
}))
vi.mock('@dashboard/services/analyticsService', () => ({ analyticsService: { track: vi.fn() } }))
vi.mock('@shared/analytics/publicAnalytics', () => ({ trackAuthStep: trackStepMock }))

import { HEALTH_CONSENT_COPY } from '@dosiq/core'
import Auth from '../Auth'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

async function submitSignup() {
  render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } })
  fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'secret123' } })
  fireEvent.click(screen.getByLabelText(HEALTH_CONSENT_COPY.label))
  fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
  await screen.findByRole('button', { name: 'Voltar ao login' })
}

describe('Auth — etapas do funil (auth_step)', () => {
  it('cadastro enviado ⇒ signup_submitted 1×, sem dado pessoal', async () => {
    await submitSignup()
    expect(trackStepMock).toHaveBeenCalledTimes(1)
    expect(trackStepMock).toHaveBeenCalledWith('signup_submitted')
  })

  it('🔴 cadastro barrado pelo consentimento ⇒ nenhum step', () => {
    render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    expect(trackStepMock).not.toHaveBeenCalled()
  })

  it('🔴 signUp falha ⇒ nenhum step', async () => {
    signUpMock.mockRejectedValueOnce(new Error('x'))
    render(<Auth defaultLogin={false} onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'secret123' } })
    fireEvent.click(screen.getByLabelText(HEALTH_CONSENT_COPY.label))
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    await waitFor(() => expect(signUpMock).toHaveBeenCalled())
    expect(trackStepMock).not.toHaveBeenCalled()
  })

  it('"Voltar ao login" no card do código ⇒ signup_otp_back', async () => {
    await submitSignup()
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao login' }))
    expect(trackStepMock).toHaveBeenLastCalledWith('signup_otp_back')
  })

  it('"Esqueci minha senha" ⇒ forgot_open; envio ok ⇒ recovery_sent', async () => {
    render(<Auth defaultLogin onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci minha senha' }))
    expect(trackStepMock).toHaveBeenCalledWith('forgot_open')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar link de recuperação' }))
    await waitFor(() => expect(trackStepMock).toHaveBeenLastCalledWith('recovery_sent'))
    expect(trackStepMock).toHaveBeenCalledTimes(2)
  })

  it('🔴 envio da recuperação falha ⇒ sem recovery_sent', async () => {
    resetMock.mockRejectedValueOnce(new Error('x'))
    render(<Auth defaultLogin onAuthSuccess={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci minha senha' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar link de recuperação' }))
    await waitFor(() => expect(resetMock).toHaveBeenCalled())
    expect(trackStepMock).not.toHaveBeenCalledWith('recovery_sent')
  })
})
