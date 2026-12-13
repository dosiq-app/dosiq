import { describe, it, expect, vi, afterEach } from 'vitest'
import { applySessionCta, wireStickyBar } from '../session'

function storage(keys: string[]): Pick<Storage, 'length' | 'key' | 'getItem'> {
  return { length: keys.length, key: (i) => keys[i] ?? null, getItem: () => null }
}

describe('applySessionCta', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('chave de sessão do Supabase ⇒ has-session', () => {
    const el = document.createElement('html')
    expect(applySessionCta(el, storage(['sb-abc-auth-token']))).toBe(true)
    expect(el.classList.contains('has-session')).toBe(true)
  })

  it('sem sessão, sem storage ou storage que lança ⇒ variante anônima', () => {
    const el = document.createElement('html')
    expect(applySessionCta(el, storage(['outra-chave']))).toBe(false)
    expect(applySessionCta(el, undefined)).toBe(false)
    const throwing = { length: 1, key: () => { throw new Error('bloqueado') }, getItem: () => null }
    expect(applySessionCta(el, throwing)).toBe(false)
    expect(el.classList.contains('has-session')).toBe(false)
  })
})

describe('wireStickyBar', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('sem IntersectionObserver ⇒ não liga (barra fica escondida)', () => {
    document.body.innerHTML = '<section class="lp-hero"></section><aside class="lp-mobile-sticky-bar"></aside>'
    expect(wireStickyBar(document, undefined)).toBe(false)
  })

  it('hero fora da tela ⇒ barra visível e focável; de volta ⇒ escondida', () => {
    document.body.innerHTML = '<section class="lp-hero"></section><aside class="lp-mobile-sticky-bar" aria-hidden="true"></aside>'
    let cb: (entries: { isIntersecting: boolean }[]) => void = () => {}
    class FakeObserver {
      constructor(fn: typeof cb) {
        cb = fn
      }
      observe() {}
      disconnect() {}
    }
    expect(wireStickyBar(document, FakeObserver as unknown as typeof IntersectionObserver)).toBe(true)
    const bar = document.querySelector<HTMLElement>('.lp-mobile-sticky-bar')!
    cb([{ isIntersecting: false }])
    expect(bar.classList.contains('lp-mobile-sticky-bar--visible')).toBe(true)
    expect(bar.getAttribute('aria-hidden')).toBe('false')
    cb([{ isIntersecting: true }])
    expect(bar.classList.contains('lp-mobile-sticky-bar--visible')).toBe(false)
    expect(bar.getAttribute('aria-hidden')).toBe('true')
  })
})
