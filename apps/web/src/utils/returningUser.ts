/**
 * returningUser.ts — lembra, neste navegador, que alguém já entrou numa conta.
 *
 * Sem sessão, `/app` abre no cadastro (visitante novo) ou no login (quem já teve conta aqui). A marca
 * não guarda dado pessoal nem identifica a conta; sobrevive ao logout de propósito.
 */
import { isStandaloneDisplay } from '@/home/redirect'
import { APP_BASE_PATH } from '@utils/appPath'

export const RETURNING_USER_KEY = '@dosiq/returning-user'

type ReadableStorage = Pick<Storage, 'getItem'>
type WritableStorage = Pick<Storage, 'setItem'>

export function markReturningUser(storage: WritableStorage | undefined): void {
  try {
    storage?.setItem(RETURNING_USER_KEY, '1')
  } catch {
    // Storage bloqueado: segue sem a marca (abre no cadastro, como visitante novo)
  }
}

export function isReturningUser(storage: ReadableStorage | undefined): boolean {
  try {
    return storage?.getItem(RETURNING_USER_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Modo inicial da tela de auth em `/app` sem sessão. Pedido explícito na URL vence; sem ele, quem já
 * teve conta neste navegador vê o login.
 */
export function resolveAuthDefaultLogin(search: string, storage: ReadableStorage | undefined): boolean {
  const params = new URLSearchParams(search)
  if (params.has('login') || params.get('auth') === 'login') return true
  if (params.has('signup') || params.get('auth') === 'signup') return false
  return isReturningUser(storage)
}

/** Destino do logout: app instalado volta direto ao login; navegador volta à home pública. */
export function logoutDestination(win: Pick<Window, 'matchMedia' | 'navigator'>): string {
  return isStandaloneDisplay(win) ? `${APP_BASE_PATH}?login=1` : '/'
}

const APP_PATH_RE = /^\/(app|auth)(\/|$)/

/**
 * Para onde o [X] da caixa de login/cadastro leva: a página do site de onde a pessoa veio (guia,
 * home, política) quando é do próprio domínio; senão, a home.
 */
export function authCloseDestination(referrer: string, origin: string): string {
  try {
    const url = new URL(referrer)
    // Caminho com barra dupla no início (`//host`) vira URL de outro domínio no navegador.
    if (url.origin !== origin || url.pathname.startsWith('//') || APP_PATH_RE.test(url.pathname)) {
      return '/'
    }
    return url.pathname + url.search + url.hash
  } catch {
    return '/'
  }
}
