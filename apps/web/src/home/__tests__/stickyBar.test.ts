import { describe, it, expect, vi, afterEach } from 'vitest'
import { wireStickyBar } from '../stickyBar'

describe('wireStickyBar', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
    vi.clearAllTimers()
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
