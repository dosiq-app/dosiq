import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Inventário do analytics nas páginas estáticas (ADR-135). É a allowlist: toda página HTML
 * pública carrega exatamente o script do Vercel Web Analytics, e o cartão de emergência nunca
 * carrega (INV-6 da spec 074) — o fragmento da URL dele traz dado clínico e o script envia a URL.
 */

const PUBLIC = path.resolve(__dirname, '../../public')
const SCRIPT_TAG = '<script defer src="/_vercel/insights/script.js"></script>'
const NEVER = new Set(['er.html'])

function listHtml(dir: string, prefix = ''): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) return listHtml(path.join(dir, entry.name), rel)
    return entry.name.endsWith('.html') ? [rel] : []
  })
}

const ALL = listHtml(PUBLIC)
const TRACKED = ALL.filter((f) => !NEVER.has(f))

describe('inventário do analytics nas páginas públicas', () => {
  it('cobre as páginas públicas esperadas (página nova entra aqui)', () => {
    expect(TRACKED.length).toBe(17)
    for (const f of ['baixar.html', 'politica-de-privacidade.html', 'termos-de-uso.html', 'glp-1.html']) {
      expect(TRACKED).toContain(f)
    }
  })

  it.each(TRACKED)('%s carrega o script exatamente uma vez', (file) => {
    const src = fs.readFileSync(path.join(PUBLIC, file), 'utf8')
    expect(src.split(SCRIPT_TAG).length - 1).toBe(1)
  })

  it('er.html nunca referencia analytics (INV-1 da 137 / INV-6 da 074)', () => {
    const src = fs.readFileSync(path.join(PUBLIC, 'er.html'), 'utf8')
    expect(src).not.toMatch(/_vercel\/insights|@vercel\/analytics|\bva\(/)
  })
})

describe('inventário do analytics na home e na 404 (spec 143, ADR-142)', () => {
  const WEB = path.resolve(__dirname, '../..')

  it.each([
    ['index.html', 'src/home/main.ts'],
    ['404.html', 'src/home/notFound.ts'],
  ])('%s liga o analytics pela entrada própria (%s), não pela tag do script', (page, entry) => {
    const html = fs.readFileSync(path.join(WEB, page), 'utf8')
    expect(html).toContain(`<script type="module" src="/${entry}"></script>`)
    expect(html).not.toContain(SCRIPT_TAG)
    const src = fs.readFileSync(path.join(WEB, entry), 'utf8')
    expect(src.split('startPublicAnalytics(').length - 1).toBe(1)
  })
})
