import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

const injectSpy = vi.fn()
const trackSpy = vi.fn()
vi.mock('@vercel/analytics', () => ({
  inject: (...args: unknown[]) => injectSpy(...args),
  track: (...args: unknown[]) => trackSpy(...args),
}))

import { startPublicAnalytics, staticBeforeSend, trackStaticStoreClick } from '../analytics'

describe('analytics da home estática e da 404 (PO-SEC-143-1)', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it.each([
    ['', '#access_token=FAKE143&type=recovery'],
    ['?code=FAKE143', ''],
    ['?error_description=x', ''],
  ])('marcador de auth (search=%j hash=%j) ⇒ não liga o analytics', (search, hash) => {
    expect(startPublicAnalytics({ search, hash })).toBe(false)
    expect(injectSpy).not.toHaveBeenCalled()
  })

  it('sem marcador ⇒ liga com o beforeSend saneado', () => {
    expect(startPublicAnalytics({ search: '?utm_source=x', hash: '' })).toBe(true)
    expect(injectSpy).toHaveBeenCalledTimes(1)
    expect(injectSpy.mock.calls[0][0].beforeSend).toBe(staticBeforeSend)
  })

  it('beforeSend tira hash e query da URL', () => {
    const out = staticBeforeSend({ type: 'pageview', url: 'https://dosiq.app/?utm_source=x#solucoes' })
    expect(out?.url).toBe('https://dosiq.app/')
  })

  it('beforeSend descarta o evento se a URL da página carrega token (mesmo depois de ligado)', () => {
    window.history.replaceState({}, '', '/#access_token=FAKE143')
    expect(staticBeforeSend({ type: 'pageview', url: 'https://dosiq.app/#access_token=FAKE143' })).toBeNull()
  })

  it('beforeSend descarta URL inválida', () => {
    expect(staticBeforeSend({ type: 'pageview', url: 'não é url' })).toBeNull()
  })

  it('store_click sai com loja e ponto, sem dado pessoal', () => {
    trackStaticStoreClick('ios', 'atf')
    expect(trackSpy).toHaveBeenCalledWith('store_click', { store: 'ios', point: 'atf' })
  })
})
