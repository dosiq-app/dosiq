/**
 * appPath.ts — o SPA da web mora em `/app` (a raiz é a home estática).
 *
 * `normalizeAppPath` tira o prefixo `/app` antes de qualquer decisão que compare `pathname` com as
 * rotas internas (`/today`, `/stock`…), para que `/app/today` e `/today` signifiquem a mesma tela.
 */

/** Caminho base do SPA na web. */
export const APP_BASE_PATH = '/app'

/** `/app` → `/`, `/app/x` → `/x`; qualquer outro caminho volta intacto (`''` vira `/`). */
export function normalizeAppPath(pathname: string): string {
  if (!pathname) return '/'
  if (pathname === APP_BASE_PATH || pathname === `${APP_BASE_PATH}/`) return '/'
  if (pathname.startsWith(`${APP_BASE_PATH}/`)) {
    const rest = pathname.slice(APP_BASE_PATH.length).replace(/^\/+/, '/')
    return rest.length > 1 && rest.endsWith('/') ? rest.slice(0, -1) : rest
  }
  return pathname
}
