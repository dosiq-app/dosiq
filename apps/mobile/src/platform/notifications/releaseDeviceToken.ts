// releaseDeviceToken.ts — aparelho com sessão e SEM permissão libera o próprio token de push (ADR-134)
//
// O token sobrevive à reinstalação: quem entra negando a permissão não reivindica o token e passaria
// a receber o push de dose da conta anterior. A posse do token é a prova — o servidor desativa a
// linha em qualquer conta (`release_notification_device`, RETURNS void, só `authenticated`).
//
// Silencioso por contrato: nunca lança, nunca loga nem envia o token (nem prefixo — INV-4).
// Dedupe por (provider, userId, hash do token) no aparelho; o registro com permissão apaga a marca,
// para que a próxima negação libere de novo (o titular pode ter reativado a linha no meio).

import AsyncStorage from '@react-native-async-storage/async-storage'
import { getExpoPushToken } from './getExpoPushToken'

export type ReleaseProvider = 'expo' | 'apns_liveactivity'

const RELEASE_FLAG_PREFIX = '@dosiq/push-token-released:'

const inflight = new Map<ReleaseProvider, Promise<void>>()

/** FNV-1a 32 bits — só identifica o token na marca local, sem guardá-lo em claro. @private */
export function hashToken(token: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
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
    const flag = `${userId}:${hashToken(value)}`
    const key = RELEASE_FLAG_PREFIX + provider
    if ((await AsyncStorage.getItem(key)) === flag) return
    const { error } = await supabase.rpc('release_notification_device', {
      p_provider: provider,
      p_push_token: value,
    })
    if (error) return
    await AsyncStorage.setItem(key, flag)
  } catch {
    // Best-effort: rede/SO falhou ⇒ tenta de novo no próximo setup.
  }
}

/**
 * Libera o token deste aparelho no servidor. `token` omitido ⇒ obtém o token expo (não pede
 * permissão). Chamadas concorrentes do mesmo provider compartilham a mesma execução.
 */
export function releaseDeviceToken(args: {
  supabase: any
  userId: string | null | undefined
  provider: ReleaseProvider
  token?: string | null
}): Promise<void> {
  const { supabase, userId, provider } = args
  if (!supabase || !userId) return Promise.resolve()
  const running = inflight.get(provider)
  if (running) return running
  const p = _release({ ...args, userId }).finally(() => inflight.delete(provider))
  inflight.set(provider, p)
  return p
}
