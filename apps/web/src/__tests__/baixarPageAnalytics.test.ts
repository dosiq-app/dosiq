// baixarPageAnalytics.test.ts — /baixar mede a intenção de download antes de redirecionar à loja
// (spec 137, FR-009). A página roda num JSDOM próprio com o script dela.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { JSDOM, VirtualConsole } from 'jsdom'

const HTML = readFileSync(resolve(__dirname, '../../public/baixar.html'), 'utf8')
const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36'

const doms: JSDOM[] = []

function open(url: string, userAgent: string) {
  const navigations: string[] = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on('jsdomError', (err: Error) => {
    if (/navigation/i.test(err.message)) navigations.push(err.message)
  })
  const dom = new JSDOM(HTML, {
    url,
    runScripts: 'dangerously',
    // Sem ResourceLoader: o script do analytics não é baixado (nada de rede no teste)
    beforeParse(window) {
      Object.defineProperty(window.navigator, 'userAgent', { value: userAgent })
    },
    virtualConsole,
  })
  doms.push(dom)
  const win = dom.window as typeof dom.window & { vaq?: unknown[][] }
  return { win, navigations, doc: dom.window.document }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('/baixar — intenção de download', () => {
  afterEach(() => {
    for (const dom of doms.splice(0)) dom.window.close()
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('celular: enfileira store_redirect com loja e ct ANTES de redirecionar', async () => {
    const { win, navigations } = open('https://dosiq.app/baixar?ct=qr', IOS_UA)
    expect(win.vaq).toEqual([['event', { name: 'store_redirect', data: { store: 'ios', ct: 'qr' } }]])
    expect(navigations).toHaveLength(0)
    await sleep(400)
    expect(navigations).toHaveLength(1)
  })

  it('🔴 ct fora da whitelist ⇒ ct=baixar (nada da URL vaza para o evento)', () => {
    const { win } = open('https://dosiq.app/baixar?ct=a%40b.com', IOS_UA)
    expect(win.vaq?.[0]?.[1]).toEqual({ name: 'store_redirect', data: { store: 'ios', ct: 'baixar' } })
  })

  it('celular: redireciona uma vez só, mesmo com o teto de 700 ms', async () => {
    const { navigations } = open('https://dosiq.app/baixar?ct=header', IOS_UA)
    await sleep(900)
    expect(navigations).toHaveLength(1)
  })

  it('desktop: não redireciona; clique no selo mede store_click com o ponto de origem', async () => {
    const { win, doc, navigations } = open('https://dosiq.app/baixar?ct=sticky', DESKTOP_UA)
    await sleep(50)
    expect(win.vaq ?? []).toHaveLength(0)
    const link = doc.getElementById('android-badge-link') as HTMLAnchorElement
    expect(link.href).toContain('utm_campaign%3Dsticky')
    link.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    expect(win.vaq).toEqual([['event', { name: 'store_click', data: { store: 'android', point: 'baixar_sticky' } }]])
    expect(navigations).toHaveLength(0)
  })
})
