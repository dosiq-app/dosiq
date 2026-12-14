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
