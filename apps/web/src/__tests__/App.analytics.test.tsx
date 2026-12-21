import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'

let mockUser: any = null
let authCallback: any = null
const SESSION_KEY = 'sb-testref-auth-token'

vi.mock('@shared/utils/supabase', () => ({
  supabase: { auth: { getSession: vi.fn(() => Promise.resolve({ data: { session: null } })) } },
  getCurrentUser: vi.fn(() => Promise.resolve(mockUser)),
  getCurrentSession: vi.fn(() => Promise.resolve(null)),
  isPasswordRecoveryPending: vi.fn(() => false),
  markPasswordRecovery: vi.fn(),
  clearPasswordRecovery: vi.fn(),
  onAuthStateChange: vi.fn((cb) => {
    authCallback = cb
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  }),
}))

const analyticsSpy = vi.fn((_props: any) => null)
const trackSpy = vi.fn()
vi.mock('@vercel/analytics/react', () => ({
  Analytics: (props: any) => analyticsSpy(props),
  track: (...args: unknown[]) => trackSpy(...args),
}))

vi.mock('../views/Auth', () => ({ default: () => <div>auth-mock</div> }))
vi.mock('../AuthenticatedShell', () => ({ default: () => <div>shell-logado</div> }))

import App from '../App'
import { isPublicTrackingOn, publicBeforeSend, setPublicTracking } from '@shared/analytics/publicAnalytics'

describe('App — analytics da área pública (spec 137)', () => {
  beforeEach(() => {
    mockUser = null
    setPublicTracking(false)
    window.localStorage.clear()
    window.history.replaceState({}, '', '/app')
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('anônimo ⇒ monta <Analytics> com o filtro e liga a flag', async () => {
    render(<App />)
    await screen.findByText('auth-mock')
    expect(analyticsSpy).toHaveBeenCalled()
    const props = analyticsSpy.mock.calls.at(-1)![0]
    expect(props.beforeSend).toBe(publicBeforeSend)
    expect(props.mode).toBe('development')
    expect(isPublicTrackingOn()).toBe(true)
  })

  it('sinal de sessão no boot ⇒ <Analytics> não monta e a flag fica desligada', async () => {
    window.localStorage.setItem(SESSION_KEY, '{}')
    mockUser = { id: 'u1' }
    render(<App />)
    await screen.findByText('shell-logado')
    expect(analyticsSpy).not.toHaveBeenCalled()
    expect(isPublicTrackingOn()).toBe(false)
  })

  it('hash de recuperação de senha no boot ⇒ <Analytics> não monta', async () => {
    window.history.replaceState({}, '', '/app#access_token=t&type=recovery')
    render(<App />)
    await screen.findByText('auth-mock')
    expect(analyticsSpy).not.toHaveBeenCalled()
  })

  it('carregando a sessão conta como logado: flag desligada no 1º render', () => {
    const states: boolean[] = []
    analyticsSpy.mockImplementation(() => {
      states.push(isPublicTrackingOn())
      return null
    })
    window.history.replaceState({}, '', '/app?signup')
    render(<App />)
    expect(states[0]).toBe(false)
    analyticsSpy.mockImplementation(() => null)
  })

  it('/app sem sessão e sem parâmetro ⇒ auth_open 1× no modo cadastro, sem dado pessoal', async () => {
    render(<App />)
    await screen.findByText('auth-mock')
    await waitFor(() => expect(trackSpy).toHaveBeenCalledWith('auth_open', { mode: 'signup' }))
    expect(trackSpy).toHaveBeenCalledTimes(1)
  })

  it('/app?signup=1 ⇒ auth_open no modo cadastro e limpa a query', async () => {
    window.history.replaceState({}, '', '/app?signup=1')
    render(<App />)
    await screen.findByText('auth-mock')
    await waitFor(() => expect(trackSpy).toHaveBeenCalledWith('auth_open', { mode: 'signup' }))
    expect(trackSpy).toHaveBeenCalledTimes(1)
    expect(window.location.pathname + window.location.search).toBe('/app')
  })

  it('chegar em /app?login vindo da home ou de página estática ⇒ track login e limpa a query', async () => {
    window.history.replaceState({}, '', '/app?login&utm_source=x')
    render(<App />)
    await screen.findByText('auth-mock')
    await waitFor(() => expect(trackSpy).toHaveBeenCalledWith('auth_open', { mode: 'login' }))
    expect(trackSpy).toHaveBeenCalledTimes(1)
    expect(window.location.pathname + window.location.search).toBe('/app?utm_source=x')
  })

  it('recuperação de senha: flag desliga ANTES do replaceState do callback de auth', async () => {
    window.history.replaceState({}, '', '/app?login')
    render(<App />)
    await screen.findByText('auth-mock')
    expect(isPublicTrackingOn()).toBe(true)
    const states: boolean[] = []
    const original = window.history.replaceState.bind(window.history)
    const spy = vi.spyOn(window.history, 'replaceState').mockImplementation((...args) => {
      states.push(isPublicTrackingOn())
      return original(...args)
    })
    await act(async () => {
      await authCallback('PASSWORD_RECOVERY', { user: { id: 'u1' } })
    })
    expect(states.length).toBeGreaterThan(0)
    expect(states.every((on) => on === false)).toBe(true)
    spy.mockRestore()
  })
})
