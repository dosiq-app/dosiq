/**
 * publicAnalytics.ts — gate e filtro do Vercel Web Analytics na área pública da SPA (ADR-135).
 *
 * A SPA não tem router: landing e área logada vivem em `/`. Por isso o critério é o estado de
 * sessão, não o caminho. A flag é de módulo (não de contexto React) porque o `beforeSend` roda
 * fora da árvore e o script injetado sobrevive à desmontagem do componente: depois do login, o
 * script segue vivo e trata `replaceState` como page view — a flag é a barreira.
 *
 * Na dúvida, não envia: a flag nasce desligada e só liga quando o App resolve "sem sessão".
 */
import { track } from '@vercel/analytics/react'
import type { BeforeSendEvent } from '@vercel/analytics/react'

let publicTrackingOn = false

export function setPublicTracking(on: boolean): void {
  publicTrackingOn = on
}

export function isPublicTrackingOn(): boolean {
  return publicTrackingOn
}

/** URL sem fragmento e com a query reduzida a `utm_*`. Lança se a URL for inválida. */
export function sanitizeAnalyticsUrl(raw: string): string {
  const url = new URL(raw)
  url.hash = ''
  const kept = new URLSearchParams()
  url.searchParams.forEach((value, key) => {
    if (key.startsWith('utm_')) kept.append(key, value)
  })
  url.search = kept.toString()
  return url.toString()
}

export function publicBeforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  if (!publicTrackingOn) return null
  try {
    return { ...event, url: sanitizeAnalyticsUrl(event.url) }
  } catch {
    return null
  }
}

/** Abertura de login/cadastro: não têm caminho próprio na SPA. Sem propriedade pessoal. */
export function trackAuthOpen(mode: 'login' | 'signup'): void {
  if (!publicTrackingOn) return
  track('auth_open', { mode })
}
