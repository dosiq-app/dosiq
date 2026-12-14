import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * A raiz (`/`) é a home estática: CTA de entrar/criar conta que aponta para `/?…` cai na home,
 * sem formulário. Todo link público de auth aponta para `/app?login=1` ou `/app?signup=1`.
 */

const WEB = path.resolve(__dirname, '../..')
const PUBLIC = path.join(WEB, 'public')

function listHtml(dir: string, prefix = ''): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) return listHtml(path.join(dir, entry.name), rel)
    return entry.name.endsWith('.html') ? [rel] : []
  })
}

const FILES = [
  ...listHtml(PUBLIC).map((f) => path.join(PUBLIC, f)),
  path.join(WEB, 'index.html'),
  path.join(WEB, '404.html'),
]

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

describe('links públicos de auth apontam para /app', () => {
  it.each(FILES.map((f) => [path.relative(WEB, f)]))('%s não tem href="/?', (rel) => {
    const src = fs.readFileSync(path.join(WEB, rel), 'utf8')
    expect(src).not.toContain('href="/?')
  })

  it('as páginas estáticas que tinham CTA de auth passam a usar /app?login=1 e /app?signup=1', () => {
    const all = FILES.map((f) => fs.readFileSync(f, 'utf8')).join('\n')
    expect(all).toContain('href="/app?login=1"')
    expect(all).toContain('href="/app?signup=1"')
  })
})
