/**
 * redirect.ts — quando a home estática (`/`) repassa para o app web (`/app`).
 *
 * Repassa só em três casos: retorno de auth do Supabase na URL (hash ou query), app instalado
 * aberto em modo standalone, ou link antigo para `/?login=1` / `/?signup=1` / `/?auth=…`. O destino
 * é sempre o caminho constante `/app` com a query e o hash originais: nada na URL escolhe o
 * destino (sem open redirect), e o token segue intacto para o SPA ler.
 */
import { hasUrlAuthSignal } from '@utils/authSignal'
import { APP_BASE_PATH } from '@utils/appPath'

type LocationLike = Pick<Location, 'search' | 'hash'>

const LEGACY_AUTH_PARAMS = ['login', 'signup', 'auth']

function hasLegacyAuthParam(search: string): boolean {
  if (!search) return false
  try {
    const params = new URLSearchParams(search)
    return LEGACY_AUTH_PARAMS.some((name) => params.has(name))
  } catch {
    return false
  }
}

/** Destino do repasse (`/app` + query + hash) ou `null` quando a home deve ficar. */
export function decideHomeRedirect(location: LocationLike, isStandalone: boolean): string | null {
  const search = location.search || ''
  const hash = location.hash || ''
  if (hasUrlAuthSignal(location) || isStandalone || hasLegacyAuthParam(search)) {
    return `${APP_BASE_PATH}${search}${hash}`
  }
  return null
}

/** `display-mode: standalone` (PWA instalado) ou `navigator.standalone` (iOS). */
export function isStandaloneDisplay(win: Pick<Window, 'matchMedia' | 'navigator'>): boolean {
  try {
    if (win.matchMedia?.('(display-mode: standalone)').matches) return true
  } catch {
    // matchMedia indisponível: trata como navegador comum
  }
  return (win.navigator as Navigator & { standalone?: boolean })?.standalone === true
}
