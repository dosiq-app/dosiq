// handleDeepLinkUrl — link de autenticação que volta do e-mail (recuperação de senha e cadastro).
//
// Chega por `dosiq://auth/callback` (dev) ou `https://dosiq.app/auth/callback` (Universal/App
// Link). Fluxo implícito: tokens no fragmento. PKCE: `?code=`. Link expirado ou já usado: o
// servidor devolve `error_code` no fragmento, sem tokens.
//
// Recuperação liga o gate ANTES de abrir a sessão: `setSession` emite SIGNED_IN, e sem o gate
// ligado a árvore logada monta e busca dados até a recuperação ser marcada.

import { AppState } from 'react-native'
import { redactAuthUrl } from '@dosiq/core'
import { supabase } from '../platform/supabase/nativeSupabaseClient'
import { clearRecovery, markRecovery, isRecoveryActive, setRecoveryActive } from '../platform/auth/recoveryGate'
import { debugLog } from '@shared/utils/debugLog'

export interface DeepLinkOptions {
  source?: 'initial' | 'event'
  /** Link recusado pelo servidor (expirado, já usado, inválido). */
  onLinkError?: (errorCode: string) => void
}

function linkParams(url: string): URLSearchParams {
  const params = new URLSearchParams()
  const query = url.split('?')[1]?.split('#')[0]
  const hash = url.split('#')[1]
  for (const part of [query, hash]) {
    if (!part) continue
    new URLSearchParams(part).forEach((value, key) => {
      if (!params.has(key)) params.set(key, value)
    })
  }
  return params
}

export async function handleDeepLinkUrl(url: string, options: DeepLinkOptions = {}): Promise<void> {
  const { source = 'event', onLinkError } = options
  debugLog('Navigation', 'deep link recebido', { source, appState: AppState.currentState, url: redactAuthUrl(url) })
  if (!url || !url.includes('auth/callback')) return

  const sp = linkParams(url)
  const type = sp.get('type')

  const errorCode = sp.get('error_code') ?? sp.get('error')
  if (errorCode) {
    onLinkError?.(errorCode)
    return
  }

  // Link que falha não desfaz uma recuperação que já estava em andamento antes dele.
  const recoveryWasActive = isRecoveryActive()
  const abandonRecovery = async () => {
    if (!recoveryWasActive) await clearRecovery()
  }

  const code = sp.get('code')
  if (code) {
    if (type === 'recovery') setRecoveryActive(true)
    try {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code)
      debugLog('Navigation', 'exchangeCodeForSession', error ? `falhou: ${error.message}` : 'ok')
      if (type !== 'recovery') return
      if (error) await abandonRecovery()
      else await markRecovery(data?.session?.user?.id)
    } catch (e: unknown) {
      debugLog('Navigation', 'Exceção em exchangeCodeForSession', (e as Error)?.message)
      if (type === 'recovery') await abandonRecovery()
    }
    return
  }

  const accessToken = sp.get('access_token')
  const refreshToken = sp.get('refresh_token')
  if (!accessToken || !refreshToken || (type !== 'recovery' && type !== 'signup')) {
    debugLog('Navigation', 'deep link sem sessão reconhecível')
    return
  }

  if (type === 'recovery') setRecoveryActive(true)
  try {
    const { data, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    })
    debugLog('Navigation', `setSession ${type}`, error ? `falhou: ${error.message}` : 'ok')
    if (type !== 'recovery') return
    if (error) await abandonRecovery()
    else await markRecovery(data?.session?.user?.id)
  } catch (e: unknown) {
    debugLog('Navigation', `Exceção em setSession ${type}`, (e as Error)?.message)
    if (type === 'recovery') await abandonRecovery()
  }
}
