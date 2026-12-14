/**
 * Entrada JS da home estática (`/`). Sem React.
 *
 * Ordem importa: o repasse para `/app` vem antes de tudo e encerra sem ligar o analytics, para
 * que uma URL com token de auth nunca seja enviada a terceiros.
 */
import { decideHomeRedirect, isStandaloneDisplay } from './redirect'
import { startPublicAnalytics, trackStaticStoreClick } from './analytics'
import { wireStoreClicks } from './storeClicks'
import { wireStickyBar } from './stickyBar'

const target = decideHomeRedirect(window.location, isStandaloneDisplay(window))
if (target) {
  window.location.replace(target)
} else {
  wireStickyBar(document, typeof IntersectionObserver === 'undefined' ? undefined : IntersectionObserver)
  if (startPublicAnalytics(window.location)) {
    wireStoreClicks(
      document,
      ({ store, point }) => trackStaticStoreClick(store, point),
      (href) => window.location.assign(href),
    )
  }
}
