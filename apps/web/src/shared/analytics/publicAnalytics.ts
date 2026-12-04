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

/**
 * URL sem fragmento e sem query: origem medida só pelo referrer. Os `utm_*` só aparecem no
 * painel com o Analytics Plus; sem ele, mandá-los seria enviar dado sem uso. Lança se inválida.
 */
export function sanitizeAnalyticsUrl(raw: string): string {
  const url = new URL(raw)
  url.hash = ''
  url.search = ''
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

/**
 * Etapas do funil dentro da tela de Auth, antes de existir sessão. A conclusão (código válido,
 * login) não é medida: cai na fronteira da sessão, onde nada sai (INV-2).
 */
export type AuthStep = 'signup_submitted' | 'signup_otp_back' | 'forgot_open' | 'recovery_sent'

export function trackAuthStep(step: AuthStep): void {
  if (!publicTrackingOn) return
  track('auth_step', { step })
}

/**
 * Intenção de download na landing da SPA. `point` é o ponto de clique já usado na atribuição das
 * lojas (`storeLinks.ts`); `baixar` = ponte `/baixar`, que resolve a loja pelo aparelho.
 */
export function trackStoreClick(store: 'ios' | 'android' | 'baixar', point: string): void {
  if (!publicTrackingOn) return
  track('store_click', { store, point })
}
