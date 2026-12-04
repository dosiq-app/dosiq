import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const trackMock = vi.fn()
vi.mock('@vercel/analytics/react', () => ({ track: (...args: unknown[]) => trackMock(...args) }))

import {
  isPublicTrackingOn,
  publicBeforeSend,
  sanitizeAnalyticsUrl,
  setPublicTracking,
  trackAuthOpen,
  trackAuthStep,
  trackStoreClick,
} from '../publicAnalytics'

const pageview = (url: string) => ({ type: 'pageview' as const, url })

describe('publicAnalytics', () => {
  beforeEach(() => setPublicTracking(false))
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('flag nasce desligada: nenhum evento sai antes de o App resolver "sem sessão"', async () => {
    vi.resetModules()
    const fresh = await import('../publicAnalytics')
    expect(fresh.isPublicTrackingOn()).toBe(false)
    expect(fresh.publicBeforeSend(pageview('https://dosiq.app/'))).toBeNull()
  })

  it('flag desligada (logado ou carregando) ⇒ descarta page view e evento', () => {
    expect(publicBeforeSend(pageview('https://dosiq.app/'))).toBeNull()
    expect(publicBeforeSend({ type: 'event', url: 'https://dosiq.app/' })).toBeNull()
  })

  it('anônimo ⇒ mantém; logado em `/` ⇒ null; logout ⇒ volta a manter', () => {
    setPublicTracking(true)
    expect(publicBeforeSend(pageview('https://dosiq.app/'))).toEqual(pageview('https://dosiq.app/'))
    setPublicTracking(false)
    expect(publicBeforeSend(pageview('https://dosiq.app/'))).toBeNull()
    setPublicTracking(true)
    expect(isPublicTrackingOn()).toBe(true)
    expect(publicBeforeSend(pageview('https://dosiq.app/'))).not.toBeNull()
  })

  it('remove o fragmento e a query inteira (inclusive utm_*)', () => {
    setPublicTracking(true)
    const out = publicBeforeSend(
      pageview('https://dosiq.app/?token=abc&utm_source=x&email=a%40b.c#access_token=secret&type=recovery')
    )
    expect(out?.url).toBe('https://dosiq.app/')
  })

  it('hash de recuperação de senha nunca sai', () => {
    expect(sanitizeAnalyticsUrl('https://dosiq.app/#access_token=t&refresh_token=r&type=recovery')).toBe(
      'https://dosiq.app/'
    )
  })

  it('mantém o caminho e descarta toda a query', () => {
    expect(
      sanitizeAnalyticsUrl('https://dosiq.app/glp-1?utm_source=ig&code=1&utm_campaign=c&utm_medium=m')
    ).toBe('https://dosiq.app/glp-1')
  })

  it('URL inválida ⇒ descarta (na dúvida, não envia)', () => {
    setPublicTracking(true)
    expect(publicBeforeSend(pageview('não é url'))).toBeNull()
  })

  it('trackAuthOpen só dispara com a flag ligada e sem dado pessoal', () => {
    trackAuthOpen('login')
    expect(trackMock).not.toHaveBeenCalled()
    setPublicTracking(true)
    trackAuthOpen('signup')
    expect(trackMock).toHaveBeenCalledTimes(1)
    expect(trackMock).toHaveBeenCalledWith('auth_open', { mode: 'signup' })
  })

  it('trackAuthStep só dispara com a flag ligada', () => {
    trackAuthStep('signup_submitted')
    expect(trackMock).not.toHaveBeenCalled()
    setPublicTracking(true)
    trackAuthStep('recovery_sent')
    expect(trackMock).toHaveBeenCalledWith('auth_step', { step: 'recovery_sent' })
  })

  it('trackStoreClick só dispara com a flag ligada, com loja e ponto', () => {
    trackStoreClick('ios', 'atf')
    expect(trackMock).not.toHaveBeenCalled()
    setPublicTracking(true)
    trackStoreClick('android', 'final')
    expect(trackMock).toHaveBeenCalledWith('store_click', { store: 'android', point: 'final' })
  })
})
