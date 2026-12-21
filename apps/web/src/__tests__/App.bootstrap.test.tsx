import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { isRecoveryPending, parseRecoveryMarker, serializeRecoveryMarker, RECOVERY_MARKER_KEY } from '@dosiq/core'
import { useConsentGate } from '@shared/hooks/useConsentGate'
import { useNotificationLog } from '@shared/hooks/useNotificationLog'

let mockUser: any = null
let mockAmr: any = null
let authStateCallback: any = null
const SESSION_KEY = 'sb-testref-auth-token'

vi.mock('@shared/utils/supabase', () => {
  return {
  supabase: {
    auth: {
      getSession: vi.fn(() => Promise.resolve({ data: { session: mockUser ? { user: mockUser } : null } })),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => Promise.resolve({ data: [], error: null })),
    })),
  },
  getCurrentUser: vi.fn(() => Promise.resolve(mockUser)),
  getUserId: vi.fn(() => Promise.resolve(mockUser?.id ?? null)),
  getCurrentSession: vi.fn(() => Promise.resolve(mockUser ? { user: mockUser, amr: mockAmr } : null)),
  // Mesma regra do real: amr da sessão + marcador do core no localStorage
  isPasswordRecoveryPending: vi.fn((session: any) => {
    const userId = session?.user?.id
    if (!userId) return false
    const marker = parseRecoveryMarker(window.localStorage.getItem(RECOVERY_MARKER_KEY))
    return isRecoveryPending({ amr: session.amr ?? null, marker, userId })
  }),
  markPasswordRecovery: vi.fn((userId: string) => {
    window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker(userId, 1))
  }),
  clearPasswordRecovery: vi.fn(() => window.localStorage.removeItem(RECOVERY_MARKER_KEY)),
  completePasswordRecovery: vi.fn(),
  cancelPasswordRecovery: vi.fn(),
  onAuthStateChange: vi.fn((cb) => {
    authStateCallback = cb
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  }),
  }
})

const dashboardProviderSpy = vi.fn(({ children }: { children: React.ReactNode }) => (
  <div data-testid="dashboard-provider-mock">{children}</div>
))
vi.mock('@dashboard/hooks/useDashboardContext', () => ({
  DashboardProvider: (props: any) => dashboardProviderSpy(props),
  useDashboard: vi.fn(() => ({})),
}))

const onboardingProviderSpy = vi.fn(({ children }: { children: React.ReactNode }) => (
  <div data-testid="onboarding-provider-mock">{children}</div>
))
vi.mock('@shared/components/onboarding', () => ({
  OnboardingProvider: (props: any) => onboardingProviderSpy(props),
  OnboardingWizard: () => null,
}))

vi.mock('@shared/hooks/useNotificationLog', () => ({
  useNotificationLog: vi.fn(() => ({ data: [] })),
}))

vi.mock('@shared/hooks/useUnreadNotificationCount', () => ({
  useUnreadNotificationCount: vi.fn(() => ({ unreadCount: 0 })),
}))

vi.mock('@shared/hooks/useConsentGate', () => ({
  useConsentGate: vi.fn(() => ({
    locked: false,
    needsRegularization: false,
    ready: true,
    mode: 'consented',
    refresh: vi.fn(),
  })),
  ConsentGateProvider: ({ children }: any) => <div data-testid="consent-gate-provider">{children}</div>,
  isConsentAllowedView: vi.fn(() => true),
}))

vi.mock('@shared/hooks/useStockTracking', () => ({
  useStockTracking: vi.fn(() => ({ enabled: true, ready: true })),
  StockTrackingProvider: ({ children }: any) => <div data-testid="stock-tracking-provider">{children}</div>,
}))

vi.mock('@features/measures/services/measuresRepo', () => ({
  measuresRepo: { create: vi.fn() },
}))

vi.mock('@vercel/speed-insights/react', () => ({
  SpeedInsights: () => null,
}))

vi.mock('@shared/components/MobileAppBanner', () => ({
  default: () => null,
}))

// Lazy imports mock/fallback pass-through
vi.mock('@shared/components/ui/BottomNav', () => ({
  default: () => <div data-testid="bottom-nav">BottomNav</div>,
}))
vi.mock('@shared/components/ui/Sidebar', () => ({
  default: () => <div data-testid="sidebar">Sidebar</div>,
}))

const installPromptSpy = vi.fn(() => <div data-testid="install-prompt-mock">InstallPrompt</div>)
vi.mock('@shared/components/pwa/InstallPrompt', () => ({
  default: () => installPromptSpy(),
}))

// Teste do gate de boot: a view real (Dashboard e cia.) fica fora
vi.mock('../AppViewRouter', () => ({
  default: () => <div data-testid="view-router-mock" />,
}))

const registerPwaSpy = vi.fn()
vi.mock('@shared/components/pwa/pwaRegistration', () => ({
  registerPwa: () => registerPwaSpy(),
}))

import App from '../App'

describe('App Bootstrap & Gating (Spec 110 / PO-110-3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUser = null
    mockAmr = null
    authStateCallback = null
    window.localStorage.clear()
    window.history.replaceState({}, '', '/app')

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })

    const existingManifest = document.querySelector('link[rel="manifest"]')
    if (existingManifest) existingManifest.remove()
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('quando anônimo (session === null) em /app, não monta DashboardProvider nem OnboardingProvider', async () => {
    mockUser = null
    render(<App />)

    // Aguarda o loading inicial terminar e a tela de entrar/cadastrar aparecer
    await waitFor(() => {
      expect(screen.getAllByText(/Criar conta|Entrar/i).length).toBeGreaterThan(0)
    }, { timeout: 5000 })

    // Providers de domínio NÃO devem ter sido montados para anônimo
    expect(dashboardProviderSpy).not.toHaveBeenCalled()
    expect(onboardingProviderSpy).not.toHaveBeenCalled()
  })

  it('quando anônimo (session === null) na Auth (?login), não monta DashboardProvider nem OnboardingProvider', async () => {
    mockUser = null
    window.history.replaceState({}, '', '/app?login')
    render(<App />)

    await waitFor(() => {
      expect(screen.getByText(/Entrar|Criar conta|Carregando/i)).toBeInTheDocument()
    })

    expect(dashboardProviderSpy).not.toHaveBeenCalled()
    expect(onboardingProviderSpy).not.toHaveBeenCalled()
  })

  it('quando autenticado (session válida), monta a árvore protegida com DashboardProvider e OnboardingProvider', async () => {
    mockUser = { id: 'test-user-uuid', email: 'test@dosiq.app' }
    window.localStorage.setItem(SESSION_KEY, '{}')
    render(<App />)

    await waitFor(() => {
      expect(dashboardProviderSpy).toHaveBeenCalled()
      expect(onboardingProviderSpy).toHaveBeenCalled()
    }, { timeout: 3000 })
  })

  // Spec 144 (PO-144-1/PO-144-4): recuperação pendente decide ANTES do shell — nada logado monta.
  describe('recuperação de senha pendente', () => {
    const USER = { id: 'test-user-uuid', email: 'test@dosiq.app' }

    async function expectOnlyResetScreen() {
      await screen.findByText('Nova senha', {}, { timeout: 3000 })
      expect(dashboardProviderSpy).not.toHaveBeenCalled()
      expect(onboardingProviderSpy).not.toHaveBeenCalled()
      expect(vi.mocked(useConsentGate)).not.toHaveBeenCalled()
      expect(vi.mocked(useNotificationLog)).not.toHaveBeenCalled()
      expect(registerPwaSpy).not.toHaveBeenCalled()
    }

    it('boot com sessão de recuperação (amr) abre só a tela de nova senha', async () => {
      mockUser = USER
      mockAmr = [{ method: 'recovery', timestamp: 1 }]
      window.localStorage.setItem(SESSION_KEY, '{}')
      render(<App />)
      await expectOnlyResetScreen()
    })

    it('recarregar com marcador do mesmo usuário continua na tela de nova senha', async () => {
      mockUser = USER
      mockAmr = [{ method: 'otp', timestamp: 1 }]
      window.localStorage.setItem(SESSION_KEY, '{}')
      window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker(USER.id, 1))
      render(<App />)
      await expectOnlyResetScreen()
    })

    it('marcador de outro usuário não prende a conta atual (SEC-7)', async () => {
      mockUser = USER
      mockAmr = [{ method: 'otp', timestamp: 1 }]
      window.localStorage.setItem(SESSION_KEY, '{}')
      window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('other-user', 1))
      render(<App />)
      await waitFor(() => expect(dashboardProviderSpy).toHaveBeenCalled())
    })

    it('login com senha vence marcador antigo do mesmo usuário', async () => {
      mockUser = USER
      mockAmr = [{ method: 'password', timestamp: 1 }]
      window.localStorage.setItem(SESSION_KEY, '{}')
      window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker(USER.id, 1))
      render(<App />)
      await waitFor(() => expect(dashboardProviderSpy).toHaveBeenCalled())
    })

    it('SIGNED_OUT na recuperação (Cancelar) leva ao login sem montar o shell nem esperar getSession no callback', async () => {
      mockUser = USER
      mockAmr = [{ method: 'recovery', timestamp: 1 }]
      window.localStorage.setItem(SESSION_KEY, '{}')
      render(<App />)
      await expectOnlyResetScreen()

      const sb = await import('@shared/utils/supabase')
      // getSession que nunca resolve = lock preso; o callback não pode depender dele
      const getSessionMock = vi.mocked(sb.supabase.auth.getSession)
      const previousImpl = getSessionMock.getMockImplementation()
      getSessionMock.mockImplementation(() => new Promise(() => {}))
      try {
        mockUser = null
        await act(async () => {
          await authStateCallback('SIGNED_OUT', null)
        })

        expect(screen.getAllByText(/Criar conta|Entrar/i).length).toBeGreaterThan(0)
        expect(dashboardProviderSpy).not.toHaveBeenCalled()
        expect(vi.mocked(useConsentGate)).not.toHaveBeenCalled()
        expect(window.localStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
      } finally {
        if (previousImpl) getSessionMock.mockImplementation(previousImpl)
      }
    })

    it('getSession falhando no boot ainda consulta o marcador (não abre o shell)', async () => {
      mockUser = USER
      window.localStorage.setItem(SESSION_KEY, '{}')
      window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker(USER.id, 1))
      const sb = await import('@shared/utils/supabase')
      vi.mocked(sb.getCurrentSession).mockRejectedValueOnce(new Error('lock'))
      render(<App />)
      await expectOnlyResetScreen()
    })

    it('sessão restaurada após SIGNED_OUT com recuperação pendente volta à tela de nova senha', async () => {
      mockUser = USER
      window.localStorage.setItem(SESSION_KEY, '{}')
      render(<App />)
      await waitFor(() => expect(dashboardProviderSpy).toHaveBeenCalled())
      await act(async () => {
        await authStateCallback('SIGNED_OUT', null)
      })
      // outra aba abriu um link de recuperação enquanto esta saía
      window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker(USER.id, 1))
      dashboardProviderSpy.mockClear()
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10))
      })
      expect(await screen.findByText('Nova senha')).toBeInTheDocument()
      expect(dashboardProviderSpy).not.toHaveBeenCalled()
    })

    it('evento PASSWORD_RECOVERY grava o marcador e troca para a tela de nova senha', async () => {
      mockUser = USER
      window.localStorage.setItem(SESSION_KEY, '{}')
      render(<App />)
      await waitFor(() => expect(dashboardProviderSpy).toHaveBeenCalled())

      await act(async () => {
        await authStateCallback('PASSWORD_RECOVERY', { user: USER })
      })

      await screen.findByText('Nova senha', {}, { timeout: 3000 })
      expect(parseRecoveryMarker(window.localStorage.getItem(RECOVERY_MARKER_KEY))?.user_id).toBe(USER.id)
    })
  })

  it('quando anônimo (session === null), InstallPrompt não monta e registro do SW / manifesto não é acionado [PO-110-7]', async () => {
    mockUser = null
    render(<App />)

    await waitFor(() => {
      expect(screen.getAllByText(/Criar conta|Entrar/i).length).toBeGreaterThan(0)
    }, { timeout: 5000 })

    expect(installPromptSpy).not.toHaveBeenCalled()
    expect(registerPwaSpy).not.toHaveBeenCalled()
    expect(document.querySelector('link[rel="manifest"]')).toBeNull()
  })

  it('quando autenticado (session válida), monta InstallPrompt e chama registro do SW [PO-110-7]', async () => {
    mockUser = { id: 'test-user-uuid', email: 'test@dosiq.app' }
    window.localStorage.setItem(SESSION_KEY, '{}')
    render(<App />)

    await waitFor(() => {
      expect(installPromptSpy).toHaveBeenCalled()
      expect(registerPwaSpy).toHaveBeenCalledTimes(1)
    })
  })

  // Spec 143: a página pública sem Supabase é a home estática (`/`). Em /app, sem sessão, o
  // runtime de auth carrega e a tela de entrar/cadastrar abre direto.
  it('/app anônimo sem sinal: carrega o auth e abre a tela de entrar/cadastrar', async () => {
    mockUser = null
    const sb = await import('@shared/utils/supabase')
    render(<App />)

    await waitFor(() => {
      expect(screen.getAllByText(/Criar conta|Entrar/i).length).toBeGreaterThan(0)
    }, { timeout: 5000 })
    expect(sb.getCurrentUser).toHaveBeenCalled()
    expect(dashboardProviderSpy).not.toHaveBeenCalled()
  })

  it('retorno de magic link (#access_token) com storage vazio restaura a sessão [PO-112-2]', async () => {
    mockUser = { id: 'test-user-uuid', email: 'test@dosiq.app' }
    window.history.replaceState({}, '', '/app#access_token=abc&type=magiclink')
    render(<App />)

    await waitFor(() => {
      expect(dashboardProviderSpy).toHaveBeenCalled()
    })
  })

  it('desmontar antes do import resolver não deixa listener registrado [E2]', async () => {
    window.localStorage.setItem(SESSION_KEY, '{}')
    const { onAuthStateChange } = await import('@shared/utils/supabase')
    vi.mocked(onAuthStateChange).mockClear()
    const { unmount } = render(<App />)
    unmount()
    await new Promise((r) => setTimeout(r, 0))
    expect(onAuthStateChange).not.toHaveBeenCalled()
  })
})
