/**
 * Entrada JS da 404 estática. Só liga o analytics (URL saneada, nada com marcador de auth) e o
 * `store_click`. Não lê o caminho pedido para escrever na página.
 */
import { startPublicAnalytics, trackStaticStoreClick } from './analytics'
import { wireStoreClicks } from './storeClicks'

if (startPublicAnalytics(window.location)) {
  wireStoreClicks(
    document,
    ({ store, point }) => trackStaticStoreClick(store, point),
    (href) => window.location.assign(href),
  )
}
