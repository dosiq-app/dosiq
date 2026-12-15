// guideHeaderInstall.test.ts — cabeçalho dos guias estáticos: no celular, só "Instalar app" (→ /baixar
// com a marca do guia); no computador, "Entrar" e "Criar conta".
import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const PUBLIC = resolve(__dirname, '../../public')
const PAGES = [
  'glp-1.html',
  'injecao-mensal.html',
  'insulina-e-glicemia.html',
  ...readdirSync(resolve(PUBLIC, 'guia'))
    .filter((f) => f.endsWith('.html'))
    .map((f) => `guia/${f}`),
]
const CSS = readFileSync(resolve(PUBLIC, 'landing-static.css'), 'utf8')

describe('cabeçalho dos guias estáticos', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it.each(PAGES)('%s: botão de instalar aponta para /baixar com o slug do próprio guia', (page) => {
    const html = readFileSync(resolve(PUBLIC, page), 'utf8')
    const slug = /ct=landing_([a-z0-9-]+)/.exec(html)?.[1]
    expect(slug).toBeTruthy()
    const header = /<header class="hd">[\s\S]*?<\/header>/.exec(html)?.[0] ?? ''
    expect(header).toContain(`href="/baixar?ct=header&amp;guia=${slug}">Instalar app</a>`)
    expect(header).toContain('hd__web" href="/app?login=1">Entrar')
    expect(header).toContain('hd__web" href="/app?signup=1">Criar conta')
  })

  it('CSS: instalar escondido no computador; no celular esconde entrar/criar conta', () => {
    expect(CSS).toMatch(/\.hd__acts \.hd__install \{\s*display: none;/)
    expect(CSS).toMatch(
      /@media \(max-width: 767px\) \{\s*\.hd__acts \.hd__web \{\s*display: none;\s*\}\s*\.hd__acts \.hd__install \{\s*display: inline-flex;/,
    )
  })
})
