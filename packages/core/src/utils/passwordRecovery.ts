/**
 * Recuperação de senha pendente — regra única de web e mobile.
 *
 * Uma sessão aberta por link/código de recuperação não dá acesso ao app antes da troca da senha.
 * Fonte primária: métodos de autenticação da sessão (`amr` do JWT). Reforço: marcador local por
 * `user_id`. Gate de interface, não autorização: o servidor continua aceitando a sessão.
 *
 * O marcador guarda só `{ user_id, ts }` — nunca token, e-mail ou senha.
 */

export const RECOVERY_MARKER_KEY = '@dosiq/recovery-pending'

export type AmrLike = ReadonlyArray<string | { method?: unknown }> | null | undefined

export interface RecoveryMarker {
  user_id: string
  ts: number
}

function amrMethods(amr: AmrLike): string[] {
  if (!Array.isArray(amr)) return []
  const methods: string[] = []
  for (const entry of amr) {
    if (typeof entry === 'string') methods.push(entry)
    else if (entry && typeof entry === 'object' && typeof entry.method === 'string') methods.push(entry.method)
  }
  return methods
}

/**
 * Lê `amr` do payload do JWT de acesso, sem verificar assinatura: serve ao gate de interface, não a
 * decisão de privilégio. Lê o token já entregue ao cliente, sem pedir a sessão de novo ao SDK.
 */
export function amrFromAccessToken(token: unknown): AmrLike {
  if (typeof token !== 'string') return null
  const g = globalThis as { atob?: (data: string) => string }
  if (typeof g.atob !== 'function') return null
  // Chamada pelo próprio globalThis: o atob do navegador recusa receiver solto (Illegal invocation).
  const decode = (data: string) => g.atob!(data)
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')
    const payload: unknown = JSON.parse(decode(b64))
    if (!payload || typeof payload !== 'object') return null
    const amr = (payload as { amr?: unknown }).amr
    return Array.isArray(amr) ? (amr as AmrLike) : null
  } catch {
    return null
  }
}

export function serializeRecoveryMarker(userId: string, now: number): string {
  const marker: RecoveryMarker = { user_id: userId, ts: now }
  return JSON.stringify(marker)
}

export function parseRecoveryMarker(raw: string | null | undefined): RecoveryMarker | null {
  if (typeof raw !== 'string' || raw === '') return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const { user_id: userId, ts } = value as Record<string, unknown>
  if (typeof userId !== 'string' || userId === '') return null
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return null
  return { user_id: userId, ts }
}

/**
 * Pendente quando a sessão veio de recuperação (`amr` = recovery) ou quando há marcador do MESMO
 * usuário e a sessão não foi aberta com senha. Login com senha vence marcador antigo: quem desistiu
 * da recuperação e entrou com a senha não fica preso na tela de nova senha.
 */
export function isRecoveryPending(input: {
  amr: AmrLike
  marker: RecoveryMarker | null
  userId: string | null | undefined
}): boolean {
  const { amr, marker, userId } = input
  if (!userId) return false
  const methods = amrMethods(amr)
  if (methods.includes('recovery')) return true
  if (methods.includes('password')) return false
  return marker !== null && marker.user_id === userId
}
