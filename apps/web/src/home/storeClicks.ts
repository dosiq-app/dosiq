/**
 * storeClicks.ts — `store_click` dos links de loja da home e da 404.
 *
 * A loja e o ponto saem do próprio `href` (os links trazem a atribuição da 111:
 * `ct=landing_home_<ponto>` na App Store, `utm_campaign%3D<ponto>` no Google Play, `/baixar?ct=<ponto>`).
 * Assim o HTML continua sendo a única fonte dos links.
 */
import type { StoreName } from './analytics'

export interface StoreClick {
  store: StoreName
  point: string
}

/** Espera do envio antes de sair da página no mesmo separador (mesmo valor do `/baixar`). */
export const FLUSH_MS = 150

export function parseStoreHref(href: string): StoreClick | null {
  let url: URL
  try {
    url = new URL(href, 'https://dosiq.app')
  } catch {
    return null
  }
  if (url.hostname === 'apps.apple.com') {
    const ct = url.searchParams.get('ct') || ''
    const m = /^landing_home_([a-z0-9_-]+)$/.exec(ct)
    return m ? { store: 'ios', point: m[1] } : null
  }
  if (url.hostname === 'play.google.com') {
    const referrer = url.searchParams.get('referrer') || ''
    const m = /utm_campaign=([a-z0-9_-]+)/.exec(referrer)
    return m ? { store: 'android', point: m[1] } : null
  }
  if (url.hostname === 'dosiq.app' && url.pathname === '/baixar') {
    const ct = url.searchParams.get('ct')
    return ct ? { store: 'baixar', point: ct } : null
  }
  return null
}

type Track = (click: StoreClick) => void
type Navigate = (href: string) => void

/** Liga o `store_click` em todo link de loja dentro de `root`. Devolve quantos ligou. */
export function wireStoreClicks(
  root: Pick<Document, 'querySelectorAll'>,
  trackClick: Track,
  navigate: Navigate,
  flushMs = FLUSH_MS,
): number {
  let wired = 0
  root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((link) => {
    const click = parseStoreHref(link.getAttribute('href') || '')
    if (!click) return
    wired += 1
    link.addEventListener('click', (event) => {
      trackClick(click)
      const opensNewTab = link.target === '_blank'
      const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0
      if (opensNewTab || modified) return
      event.preventDefault()
      setTimeout(() => navigate(link.href), flushMs)
    })
  })
  return wired
}
