import { describe, it, expect, vi, afterEach } from 'vitest'
import { parseStoreHref, wireStoreClicks } from '../storeClicks'

describe('parseStoreHref', () => {
  it.each([
    ['https://apps.apple.com/br/app/id6762740948?pt=128807500&ct=landing_home_atf&mt=8', { store: 'ios', point: 'atf' }],
    [
      'https://play.google.com/store/apps/details?id=com.coelhotv.dosiq&referrer=utm_source%3Dlanding_home%26utm_campaign%3Dfinal',
      { store: 'android', point: 'final' },
    ],
    ['/baixar?ct=sticky', { store: 'baixar', point: 'sticky' }],
    ['https://apps.apple.com/br/app/id6762740948?pt=128807500&ct=landing_home_404&mt=8', { store: 'ios', point: '404' }],
  ])('%s', (href, expected) => {
    expect(parseStoreHref(href)).toEqual(expected)
  })

  it.each(['/glp-1', '/baixar', '/app?login=1', 'https://github.com/dosiq-app/dosiq/', 'mailto:x@y.z', '#app'])(
    '%s não é link de loja',
    (href) => {
      expect(parseStoreHref(href)).toBeNull()
    },
  )
})

describe('wireStoreClicks', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  function setup() {
    document.body.innerHTML = `
      <a id="ios" target="_blank" href="https://apps.apple.com/br/app/id6762740948?pt=128807500&amp;ct=landing_home_atf&amp;mt=8">ios</a>
      <a id="baixar" href="/baixar?ct=header">baixar</a>
      <a id="guia" href="/glp-1">guia</a>`
    const track = vi.fn()
    const navigate = vi.fn()
    const wired = wireStoreClicks(document, track, navigate, 150)
    return { track, navigate, wired }
  }

  it('liga só os links de loja', () => {
    expect(setup().wired).toBe(2)
  })

  it('link em nova aba: registra e deixa o navegador abrir', () => {
    const { track, navigate } = setup()
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('ios')!.dispatchEvent(ev)
    expect(track).toHaveBeenCalledWith({ store: 'ios', point: 'atf' })
    expect(ev.defaultPrevented).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('link no mesmo separador: registra, segura a saída pelo flush e navega', () => {
    vi.useFakeTimers()
    const { track, navigate } = setup()
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.getElementById('baixar')!.dispatchEvent(ev)
    expect(track).toHaveBeenCalledWith({ store: 'baixar', point: 'header' })
    expect(ev.defaultPrevented).toBe(true)
    vi.advanceTimersByTime(150)
    expect(navigate).toHaveBeenCalledWith(expect.stringContaining('/baixar?ct=header'))
  })

  it('clique com modificador não segura a navegação', () => {
    const { navigate } = setup()
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true })
    document.getElementById('baixar')!.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })
})
