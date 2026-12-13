import { describe, it, expect } from 'vitest'
import rawConfig from '../../vercel.json'

/**
 * Com `cleanUrls: true` (spec 110), a Vercel redireciona (308) destinos `/api/<função>.ts?query` e
 * a rota responde 404 em produção — derrubou admin, web push e /api/ops em 2026-10-24. Destino de
 * rewrite para função aponta SEM extensão.
 */

const vercelConfig = rawConfig as { cleanUrls?: boolean; rewrites: { source: string; destination: string }[] }

describe('vercel.json rewrites de /api', () => {
  it('nenhum destino de /api carrega extensão de arquivo quando cleanUrls está ligado', () => {
    if (!vercelConfig.cleanUrls) return
    const withExtension = vercelConfig.rewrites
      .filter(r => r.destination.startsWith('/api/'))
      .filter(r => /\.(ts|js)(\?|$)/.test(r.destination))
      .map(r => r.destination)
    expect(withExtension).toEqual([])
  })
})

type HeaderRule = { source: string; headers: { key: string; value: string }[] }
const headerRules = (rawConfig as { headers: HeaderRule[] }).headers

describe('vercel.json topologia da web (raiz estática, SPA em /app)', () => {
  it('não existe catch-all que mande caminho desconhecido para o shell', () => {
    const toShell = vercelConfig.rewrites.filter(r => r.destination === '/index' || r.destination === '/')
    expect(toShell).toEqual([])
    const catchAll = vercelConfig.rewrites.filter(r => /^\/\(\(\?!|^\/\(\.\*\)$|^\/:path\*$/.test(r.source))
    expect(catchAll).toEqual([])
  })

  it('/app/* e /auth/* são reescritos para o SPA', () => {
    expect(vercelConfig.rewrites).toContainEqual({ source: '/app/:path*', destination: '/app' })
    expect(vercelConfig.rewrites).toContainEqual({ source: '/auth/:path*', destination: '/app' })
  })

  const SECURITY = {
    'Content-Security-Policy': "frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  }

  it.each(['/app', '/app/:path*', '/auth/:path*'])('%s declara os headers anti-moldura e de referrer', source => {
    const rule = headerRules.find(h => h.source === source)
    expect(rule).toBeDefined()
    for (const [key, value] of Object.entries(SECURITY)) {
      expect(rule?.headers).toContainEqual({ key, value })
    }
  })

  it('headers de segurança só existem nas rotas do SPA (nenhuma regra global)', () => {
    const keys = Object.keys(SECURITY)
    const sources = headerRules
      .filter(h => h.headers.some(x => keys.includes(x.key)))
      .map(h => h.source)
      .sort()
    expect(sources).toEqual(['/app', '/app/:path*', '/auth/:path*'])
  })
})
