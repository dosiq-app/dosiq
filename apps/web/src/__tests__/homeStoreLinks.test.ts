import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseStoreHref } from '../home/storeClicks'

/**
 * Links das lojas escritos no HTML da home (spec 111 + 143). Os links não saem mais de um helper
 * TS: este teste guarda o formato da atribuição e a paridade com a ponte /baixar.
 */

const WEB = path.resolve(__dirname, '../..')
const HOME = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8')
const BAIXAR = fs.readFileSync(path.join(WEB, 'public/baixar.html'), 'utf8')

const storeHrefs = [...HOME.matchAll(/href="([^"]+)"/g)]
  .map((m) => m[1].replace(/&amp;/g, '&'))
  .filter((h) => parseStoreHref(h) !== null)

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

describe('links de loja da home', () => {
  it('cobre os pontos da 111 que têm link (atf, header, sticky, section, final)', () => {
    const points = new Set(storeHrefs.map((h) => parseStoreHref(h)!.point))
    expect([...points].sort()).toEqual(['atf', 'final', 'header', 'section', 'sticky'])
  })

  it.each(storeHrefs)('%s segue o formato de atribuição', (href) => {
    const { store, point } = parseStoreHref(href)!
    if (store === 'ios') {
      expect(href).toBe(`https://apps.apple.com/br/app/id6762740948?pt=128807500&ct=landing_home_${point}&mt=8`)
    } else if (store === 'android') {
      expect(href).toBe(
        `https://play.google.com/store/apps/details?id=com.coelhotv.dosiq&referrer=utm_source%3Dlanding_home%26utm_campaign%3D${point}`,
      )
      expect(href).not.toMatch(/[?&]utm_source=/)
    } else {
      expect(href).toBe(`/baixar?ct=${point}`)
    }
  })

  it('todo ponto usado em /baixar?ct= está na allowlist da ponte', () => {
    const allowed = /ALLOWED_POINTS = \[([^\]]+)\]/.exec(BAIXAR)![1]
    for (const href of storeHrefs.filter((h) => h.startsWith('/baixar'))) {
      expect(allowed).toContain(`'${parseStoreHref(href)!.point}'`)
    }
  })
})
