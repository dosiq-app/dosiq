/**
 * Entrada JS da home estática (`/`). Sem React.
 *
 * Ordem importa: o repasse para `/app` vem antes de tudo e encerra sem ligar o analytics, para
 * que uma URL com token de auth nunca seja enviada a terceiros.
 */
import { decideHomeRedirect, isStandaloneDisplay } from './redirect'
import { startPublicAnalytics, trackStaticStoreClick } from './analytics'
import { wireStoreClicks } from './storeClicks'
import { applySessionCta, wireStickyBar } from './session'

function readStorage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

const target = decideHomeRedirect(window.location, isStandaloneDisplay(window))
if (target) {
  window.location.replace(target)
} else {
  applySessionCta(document.documentElement, readStorage())
  wireStickyBar(document, typeof IntersectionObserver === 'undefined' ? undefined : IntersectionObserver)
  if (startPublicAnalytics(window.location)) {
    wireStoreClicks(
      document,
      ({ store, point }) => trackStaticStoreClick(store, point),
      (href) => window.location.assign(href),
    )
  }
}
