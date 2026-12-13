/**
 * analytics.ts — Vercel Web Analytics da home estática e da 404 (ADR-135 + emenda ADR-142).
 *
 * Página estática não tem sessão: o gate é a URL. Com marcador de auth na URL (token de e-mail do
 * Supabase), nada é enviado — nem o pageview — porque a URL carrega credencial. Sem marcador, todo
 * evento sai com a URL saneada (sem hash e sem query).
 */
import { inject, track } from '@vercel/analytics'
import type { BeforeSendEvent } from '@vercel/analytics'
import { hasUrlAuthSignal } from '@utils/authSignal'
import { sanitizeAnalyticsUrl } from '@shared/analytics/analyticsUrl'

export function staticBeforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  if (typeof window !== 'undefined' && hasUrlAuthSignal(window.location)) return null
  try {
    return { ...event, url: sanitizeAnalyticsUrl(event.url) }
  } catch {
    return null
  }
}

/** Liga o analytics; não liga nada quando a URL tem marcador de auth. Devolve se ligou. */
export function startPublicAnalytics(location: Pick<Location, 'search' | 'hash'>): boolean {
  if (hasUrlAuthSignal(location)) return false
  inject({ beforeSend: staticBeforeSend })
  return true
}

export type StoreName = 'ios' | 'android' | 'baixar'

export function trackStaticStoreClick(store: StoreName, point: string): void {
  track('store_click', { store, point })
}
