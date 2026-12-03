// releaseDeviceToken.ts — aparelho com sessão e SEM permissão libera o próprio token de push (ADR-134)
//
// O token sobrevive à reinstalação: quem entra negando a permissão não reivindica o token e passaria
// a receber o push de dose da conta anterior. A posse do token é a prova — o servidor desativa a
// linha em qualquer conta (`release_notification_device`, RETURNS void, só `authenticated`).
//
// Silencioso por contrato: nunca lança, nunca loga nem envia o token (nem prefixo — INV-4).
// Dedupe por (provider, userId, hash do token) no aparelho; o registro com permissão apaga a marca,
// para que a próxima negação libere de novo (o titular pode ter reativado a linha no meio).
// Ordem com o registro: quem registra espera a liberação em voo do mesmo provider
// (`awaitPendingRelease`) — senão a liberação atrasada desativaria o token recém-registrado.

import AsyncStorage from '@react-native-async-storage/async-storage'
import { getExpoPushToken } from './getExpoPushToken'
import { PUSH_TOKEN_KEY } from './pushTokenKey'

export type ReleaseProvider = 'expo' | 'apns_liveactivity'

const RELEASE_FLAG_PREFIX = '@dosiq/push-token-released:'

const inflight = new Map<string, Promise<void>>()

/** FNV-1a 32 bits — só identifica o token na marca local, sem guardá-lo em claro. @private */
export function hashToken(token: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

function flagFor(userId: string, token: string): string {
  return `${userId}:${hashToken(token)}`
}

/** Este aparelho já liberou ESTE token nesta conta? Leitura local, sem rede. */
export async function isTokenReleased(provider: ReleaseProvider, userId: string, token: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(RELEASE_FLAG_PREFIX + provider)) === flagFor(userId, token)
  } catch {
    return false
  }
}

/** Espera as liberações em voo do provider. Chamado por quem vai REGISTRAR o token. */
export async function awaitPendingRelease(provider: ReleaseProvider): Promise<void> {
  const pending = [...inflight.entries()].filter(([k]) => k.startsWith(`${provider}:`)).map(([, p]) => p)
  await Promise.all(pending)
}

/** Apaga a marca de liberação: chamado quando o aparelho registra o token com permissão. */
export async function clearReleaseFlag(provider: ReleaseProvider): Promise<void> {
  try {
    await AsyncStorage.removeItem(RELEASE_FLAG_PREFIX + provider)
  } catch {
    // Marca residual só pula UMA liberação futura da mesma conta; nunca derruba o registro.
  }
}

async function _release({ supabase, userId, provider, token }: {
  supabase: any
  userId: string
  provider: ReleaseProvider
  token?: string | null
}): Promise<void> {
  try {
    const value = token ?? (provider === 'expo' ? await getExpoPushToken() : null)
    if (!value) return
    if (await isTokenReleased(provider, userId, value)) return
    const { error } = await supabase.rpc('release_notification_device', {
      p_provider: provider,
      p_push_token: value,
    })
    if (error) return
    await AsyncStorage.setItem(RELEASE_FLAG_PREFIX + provider, flagFor(userId, value))
    // Token local some junto: o retry de foreground (usePushTokenRetry) só re-registra sem ele.
    if (provider === 'expo') await AsyncStorage.removeItem(PUSH_TOKEN_KEY)
  } catch {
    // Best-effort: rede/SO falhou ⇒ tenta de novo no próximo setup.
  }
}

/**
 * Libera o token deste aparelho no servidor. `token` omitido ⇒ obtém o token expo (não pede
 * permissão). Chamadas concorrentes da mesma conta e provider compartilham a mesma execução.
 */
export function releaseDeviceToken(args: {
  supabase: any
  userId: string | null | undefined
  provider: ReleaseProvider
  token?: string | null
}): Promise<void> {
  const { supabase, userId, provider } = args
  if (!supabase || !userId) return Promise.resolve()
  const key = `${provider}:${userId}:${args.token ? hashToken(args.token) : ''}`
  const running = inflight.get(key)
  if (running) return running
  const p = _release({ ...args, userId }).finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}
