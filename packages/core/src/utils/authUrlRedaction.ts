/**
 * Remove valores de credencial de uma URL de auth antes de qualquer log, em qualquer scheme
 * (`https://`, `dosiq://`, ...), na query e no fragmento. Parâmetros sem segredo (`type`,
 * `error_code`, ...) ficam, porque são o que o diagnóstico precisa.
 */

const SECRET_PARAMS = ['access_token', 'refresh_token', 'code', 'token', 'token_hash'] as const

const SECRET_PARAM_RE = new RegExp(`([?#&](?:${SECRET_PARAMS.join('|')})=)[^&#\\s]*`, 'gi')

export const REDACTED_VALUE = '[redigido]'

export function redactAuthUrl(url: unknown): string {
  if (typeof url !== 'string') return ''
  return url.replace(SECRET_PARAM_RE, `$1${REDACTED_VALUE}`)
}
