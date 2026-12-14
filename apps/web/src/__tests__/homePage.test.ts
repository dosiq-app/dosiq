import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * Home estática (`apps/web/index.html`, spec 143). Lida como HTML puro, sem executar JS: é o que
 * crawler e visitante sem JS recebem (PO-143-1). Também a 404 (`apps/web/404.html`).
 */

const WEB = path.resolve(__dirname, '../..')
const HOME_SRC = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8')
const NOT_FOUND_SRC = fs.readFileSync(path.join(WEB, '404.html'), 'utf8')

const APP_STORE = 'https://apps.apple.com/br/app/id6762740948?pt=128807500&ct=landing_home_'
const PLAY =
  'https://play.google.com/store/apps/details?id=com.coelhotv.dosiq&referrer=utm_source%3Dlanding_home%26utm_campaign%3D'

function parse(src: string): Document {
  return new DOMParser().parseFromString(src, 'text/html')
}

let home: Document
let notFound: Document

beforeAll(() => {
  home = parse(HOME_SRC)
  notFound = parse(NOT_FOUND_SRC)
})

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

const hrefs = (doc: Document) =>
  [...doc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') || '')

describe('home estática: conteúdo sem JS (PO-143-1)', () => {
  it('lang pt-BR, canonical da raiz, og:locale e imagem própria', () => {
    expect(home.documentElement.getAttribute('lang')).toBe('pt-BR')
    expect(home.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://dosiq.app/'
    )
    expect(home.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('pt_BR')
    expect(home.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(
      'https://dosiq.app/og-home.png'
    )
    expect(fs.existsSync(path.join(WEB, 'public/og-home.png'))).toBe(true)
  })

  it('um H1 visível com a proposta de valor', () => {
    const h1s = home.querySelectorAll('h1')
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toContain('Nunca mais erre uma dose')
    expect(h1s[0].getAttribute('style') || '').not.toContain('clip')
  })

  it('links das lojas no hero, seção e fim, com o ponto de atribuição', () => {
    const links = hrefs(home).map((h) => h.replace(/&amp;/g, '&'))
    for (const point of ['atf', 'section', 'final']) {
      expect(links).toContain(`${APP_STORE}${point}&mt=8`)
      expect(links).toContain(`${PLAY}${point}`)
    }
    for (const point of ['header', 'sticky']) {
      expect(links).toContain(`/baixar?ct=${point}`)
    }
    expect(home.querySelector('img[src="/badges/qr-baixar.svg"]')).not.toBeNull()
  })

  it('links dos guias no rodapé', () => {
    const links = hrefs(home)
    for (const guide of [
      '/glp-1',
      '/guia/horario-8-em-8-horas',
      '/insulina-e-glicemia',
      '/guia/validade-caneta-aberta',
    ]) {
      expect(links).toContain(guide)
    }
  })

  it('FAQ visível com perguntas e respostas', () => {
    const items = home.querySelectorAll('#perguntas details')
    expect(items.length).toBeGreaterThanOrEqual(5)
    for (const item of items) {
      expect(item.querySelector('summary')?.textContent?.trim().length).toBeGreaterThan(0)
      expect(item.querySelector('p')?.textContent?.trim().length).toBeGreaterThan(0)
    }
  })

  it('entidade no rodapé: razão social e CNPJ', () => {
    expect(home.body.textContent).toContain('DOSIQ DIGITAL HEALTH WEB DESIGN LTDA')
    expect(home.body.textContent).toContain('68.335.606/0001-11')
  })

  it('lugar reservado para a chamada do /plano abaixo do hero (FR-012)', () => {
    const slot = home.querySelector('[data-slot="plano"]')
    expect(slot).not.toBeNull()
    expect(slot?.previousElementSibling?.classList.contains('lp-hero')).toBe(true)
  })

  it('Smart App Banner do iOS', () => {
    expect(home.querySelector('meta[name="apple-itunes-app"]')?.getAttribute('content')).toBe(
      'app-id=6762740948, app-argument=https://dosiq.app/'
    )
  })

  it('sem bundle do SPA: uma única entrada JS, a da home', () => {
    const scripts = [...home.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))
    expect(scripts).toEqual(['/src/home/main.ts'])
    expect(HOME_SRC).not.toContain('/src/main.tsx')
    expect(HOME_SRC).not.toContain('id="root"')
  })

  it('nenhum botão: toda ação é link (funciona sem JS)', () => {
    expect(home.querySelectorAll('button')).toHaveLength(0)
  })
})

describe('home estática: entrar e sessão (US2)', () => {
  it('"Entrar" no cabeçalho leva a /app?login=1', () => {
    const entrar = [...home.querySelectorAll('header a')].find(
      (a) => a.textContent?.trim() === 'Entrar'
    )
    expect(entrar?.getAttribute('href')).toBe('/app?login=1')
  })

  it('variante com sessão leva ao app em cabeçalho, hero e fim', () => {
    const session = [...home.querySelectorAll('[data-cta="session"] a')].map((a) =>
      a.getAttribute('href')
    )
    expect(session).toEqual(['/app', '/app', '/app'])
  })

  it('variante anônima e com sessão do hero ficam na mesma célula (sem salto de layout)', () => {
    const stack = home.querySelector('.lp-hero__cta.cta-stack')
    expect(stack?.querySelectorAll(':scope > .cta-stack__item')).toHaveLength(2)
  })
})

describe('acessibilidade estrutural (PO-143-8)', () => {
  it.each([
    ['home', () => home],
    ['404', () => notFound],
  ])('%s: link de pular é o primeiro foco e leva ao main', (_name, doc) => {
    const d = doc()
    const first = d.body.querySelector('a, button, summary, input')
    expect(first?.classList.contains('skip-link')).toBe(true)
    const target = first?.getAttribute('href')?.slice(1)
    expect(d.querySelector(`main#${target}`)).not.toBeNull()
  })

  it.each([
    ['home', () => home],
    ['404', () => notFound],
  ])('%s: landmarks header, nav, main e footer', (_name, doc) => {
    const d = doc()
    for (const tag of ['header', 'nav', 'main', 'footer']) {
      expect(d.querySelector(tag), tag).not.toBeNull()
    }
  })

  it('imagens com alt declarado e dimensões', () => {
    for (const d of [home, notFound]) {
      for (const img of d.querySelectorAll('img')) {
        expect(img.hasAttribute('alt')).toBe(true)
        expect(img.getAttribute('width')).toBeTruthy()
        expect(img.getAttribute('height')).toBeTruthy()
      }
    }
  })

  it('home.css desliga animações com prefers-reduced-motion e declara foco visível', () => {
    const css = fs.readFileSync(path.join(WEB, 'src/home/home.css'), 'utf8')
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/
    )
    expect(css).toContain(':focus-visible')
  })

  it('botões-link da sessão vencem o color: inherit dos links da página', () => {
    const css = fs.readFileSync(path.join(WEB, 'src/home/home.css'), 'utf8')
    expect(css).toMatch(
      /\.landing-prototype-root a\.lp-btn--header,\s*\.landing-prototype-root a\.lp-btn--primary\s*\{\s*color: var\(--lp-white\)/
    )
    expect(css).toMatch(/\.landing-prototype-root a\.lp-btn--white\s*\{\s*color: var\(--lp-green-600\)/)
  })
})

describe('404 estática (AC-3.1, PO-SEC-143-4)', () => {
  it('noindex, H1 curto e saídas: home, Entrar, lojas (ponto 404) e 4 guias', () => {
    expect(notFound.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex')
    expect(notFound.querySelector('h1')?.textContent).toBe('Não achamos essa página')
    const links = hrefs(notFound).map((h) => h.replace(/&amp;/g, '&'))
    expect(links).toContain('/')
    expect(links).toContain('/app?login=1')
    expect(links).toContain(`${APP_STORE}404&mt=8`)
    expect(links).toContain(`${PLAY}404`)
    for (const guide of [
      '/glp-1',
      '/guia/horario-8-em-8-horas',
      '/guia/validade-caneta-aberta',
      '/insulina-e-glicemia',
    ]) {
      expect(links).toContain(guide)
    }
  })

  it('não tem script que leia a URL para escrever na página', () => {
    const inline = [...notFound.querySelectorAll('script:not([src])')].filter(
      (s) => s.getAttribute('type') !== 'speculationrules'
    )
    expect(inline).toHaveLength(0)
    const scripts = [...notFound.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))
    expect(scripts).toEqual(['/src/home/notFound.ts'])
    const entry = fs.readFileSync(path.join(WEB, 'src/home/notFound.ts'), 'utf8')
    expect(entry).not.toMatch(/innerHTML|textContent\s*=|document\.write|insertAdjacentHTML/)
  })
})

describe('home e 404 sem cliente do Supabase (PO-SEC-143-4, fonte)', () => {
  it.each([
    'main.ts',
    'notFound.ts',
    'redirect.ts',
    'analytics.ts',
    'storeClicks.ts',
    'session.ts',
  ])('src/home/%s não importa supabase nem React', (file) => {
    const src = fs.readFileSync(path.join(WEB, 'src/home', file), 'utf8')
    expect(src).not.toMatch(/from ['"][^'"]*supabase/)
    expect(src).not.toMatch(/from ['"]react/)
    expect(src).not.toContain('@vercel/analytics/react')
  })
})

describe('carregamento rápido da raiz e da 404', () => {
  it.each([
    ['home', () => home],
    ['404', () => notFound],
  ])('%s: logo completo em SVG no cabeçalho e no rodapé, sem texto em fonte de marca', (_n, doc) => {
    const logos = [...doc().querySelectorAll('img.lp-brand__logo')]
    expect(logos.map((l) => l.getAttribute('src'))).toEqual(['/dosiq-full-logo.svg', '/dosiq-full-logo.svg'])
    expect(doc().querySelector('.lp-brand__text')).toBeNull()
    expect(fs.existsSync(path.join(WEB, 'public/dosiq-full-logo.svg'))).toBe(true)
  })

  it.each([
    ['home', () => HOME_SRC],
    ['404', () => NOT_FOUND_SRC],
  ])('%s: fontes servidas pelo próprio domínio, com preload das variáveis', (_n, src) => {
    expect(src()).not.toContain('fonts.googleapis.com')
    expect(src()).not.toContain('fonts.gstatic.com')
    for (const font of ['lexend-var-latin.woff2', 'public-sans-var-latin.woff2']) {
      expect(src()).toContain(
        `<link rel="preload" href="/src/home/fonts/${font}" as="font" type="font/woff2" crossorigin />`,
      )
      expect(fs.existsSync(path.join(WEB, 'src/home/fonts', font))).toBe(true)
    }
    const css = fs.readFileSync(path.join(WEB, 'src/home/home.css'), 'utf8')
    expect(css.match(/@font-face/g)).toHaveLength(2)
    expect(css.match(/font-display: swap/g)).toHaveLength(2)
    expect(css).not.toContain('Comfortaa')
    expect(fs.existsSync(path.join(WEB, 'src/home/fonts/OFL.txt'))).toBe(true)
  })

  it.each([
    ['home', () => home],
    ['404', () => notFound],
  ])('%s: CSS passa pelo build (nome com hash, cache immutable)', (_n, doc) => {
    const css = [...doc().querySelectorAll('link[rel="stylesheet"]')]
      .filter((l) => !l.closest('noscript'))
      .map((l) => l.getAttribute('href'))
    expect(css).toEqual(['/src/home/home.css'])
    expect(fs.existsSync(path.join(WEB, 'public/home.css'))).toBe(false)
  })

  it('pré-carrega /app ao apontar para o link (speculation rules)', () => {
    const rules = home.querySelector('script[type="speculationrules"]')
    expect(JSON.parse(rules!.textContent!).prefetch[0].where.href_matches).toBe('/app*')
  })

  it('imagens abaixo do hero carregam sob demanda; as do hero não', () => {
    const hero = home.querySelector('.lp-hero')!
    for (const img of hero.querySelectorAll('img')) {
      if (img.closest('.lp-qr-bridge, [class*="qr"]')) continue
      expect(img.getAttribute('loading'), img.getAttribute('src')!).not.toBe('lazy')
    }
    const after = [...home.querySelectorAll('img')].filter(
      (img) =>
        hero.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING && !hero.contains(img)
    )
    expect(after.length).toBeGreaterThan(0)
    for (const img of after)
      expect(img.getAttribute('loading'), img.getAttribute('src')!).toBe('lazy')
  })
})
