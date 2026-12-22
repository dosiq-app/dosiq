// recoveryGate — "recuperação de senha pendente" no app, fonte única.
//
// Sessão aberta por link/código de recuperação não dá acesso a nada antes da troca da senha. A
// regra é do `@dosiq/core` (amr do JWT + marcador por user_id); aqui ficam o marcador persistido
// (AsyncStorage) e o estado em memória que a navegação e o `useAuth` leem. Quem lê sessão para
// buscar dados enxerga "sem sessão" enquanto a recuperação está pendente.

import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  RECOVERY_MARKER_KEY,
  amrFromAccessToken,
  isRecoveryPending,
  parseRecoveryMarker,
  serializeRecoveryMarker,
} from '@dosiq/core'

const LEGACY_FLAG_KEY = '@dosiq/recovery-flow'

let pending = false
const listeners = new Set<() => void>()

export function isRecoveryActive(): boolean {
  return pending
}

export function setRecoveryActive(value: boolean): void {
  if (pending === value) return
  pending = value
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useRecoveryActive(): boolean {
  return useSyncExternalStore(subscribe, isRecoveryActive, isRecoveryActive)
}

/** Liga a recuperação em memória e grava o marcador do usuário (só `user_id` e horário). */
export async function markRecovery(userId: string | null | undefined): Promise<void> {
  setRecoveryActive(true)
  if (!userId) return
  try {
    await AsyncStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker(userId, Date.now()))
  } catch {
    // Sem storage a recuperação segue em memória; reabrir o app cai no `amr`.
  }
}

/** Desliga a recuperação e apaga o marcador (troca concluída, cancelar ou saída da conta). */
export async function clearRecovery(): Promise<void> {
  setRecoveryActive(false)
  try {
    await AsyncStorage.multiRemove([RECOVERY_MARKER_KEY, LEGACY_FLAG_KEY])
  } catch {
    // Marcador órfão é inofensivo: login com senha vence o marcador.
  }
}

interface SessionLike {
  access_token?: unknown
  user?: { id?: string | null } | null
}

/**
 * Decide no boot, a partir da sessão restaurada: lê o marcador e o `amr` do token já em mãos (sem
 * pedir a sessão de novo ao SDK). Marcador de outra pessoa é removido.
 */
export async function resolveRecoveryOnBoot(session: SessionLike | null | undefined): Promise<boolean> {
  const userId = session?.user?.id ?? null
  if (!userId) return false
  let raw: string | null = null
  try {
    raw = await AsyncStorage.getItem(RECOVERY_MARKER_KEY)
  } catch {
    raw = null
  }
  const marker = parseRecoveryMarker(raw)
  if (marker && marker.user_id !== userId) {
    try {
      await AsyncStorage.removeItem(RECOVERY_MARKER_KEY)
    } catch {
      // idem acima
    }
  }
  return isRecoveryPending({ amr: amrFromAccessToken(session?.access_token), marker, userId })
}
