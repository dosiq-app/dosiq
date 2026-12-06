// Política da DLQ — funções PURAS (sem I/O). ADR-136.
//
// - Quais tipos podem ser reenviados e até quando (validade por tipo, D-1/FR-010).
// - Identidade da linha: chave de assunto (D-2/FR-003).
// - Máscara de token de push em texto persistido/enviado (S4/FR-013).
// - Categoria do erro (coluna `error_category`).

import { createHash } from 'node:crypto'

export const DLQStatus = {
  FAILED: 'failed',
  PENDING: 'pending',
  RETRYING: 'retrying',
  RESOLVED: 'resolved',
  DISCARDED: 'discarded',
} as const

export type DlqStatusValue = (typeof DLQStatus)[keyof typeof DLQStatus]

export const DLQ_RETENTION_DAYS = 30
export const DLQ_DEFAULT_MAX_RETRIES = 3

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const MINUTE_MS = 60 * 1000
const DEFAULT_TOLERANCE_MINUTES = 120

/** Lembrete de dose: vale enquanto alguma ocorrência do payload está pendente e dentro da tolerância. */
export const DOSE_REMINDER_KINDS: ReadonlySet<string> = new Set([
  'dose_reminder',
  'dose_reminder_by_plan',
  'dose_reminder_misc',
])

/** Demais tipos reenviáveis: vale até o próximo ciclo do mesmo tipo (idade de `created_at`). */
export const DLQ_MAX_AGE_MS: Readonly<Record<string, number>> = {
  stock_alert: 20 * HOUR_MS,
  stock_expiry_alert: 20 * HOUR_MS,
  supply_reminder: 20 * HOUR_MS,
  adherence_report: 20 * HOUR_MS,
  daily_digest: 20 * HOUR_MS,
  titration_alert: 20 * HOUR_MS,
  prescription_alert: 20 * HOUR_MS,
  weekly_adherence: 6 * DAY_MS,
  monthly_report: 27 * DAY_MS,
}

export function isRetryableKind(kind: string | null | undefined): boolean {
  return !!kind && (DOSE_REMINDER_KINDS.has(kind) || Object.prototype.hasOwnProperty.call(DLQ_MAX_AGE_MS, kind))
}

export type DlqDiscardReason = 'kind_not_retryable' | 'expired'

export const DLQ_DISCARD_NOTES: Readonly<Record<DlqDiscardReason, string>> = {
  kind_not_retryable: 'kind_not_retryable: tipo fora da lista de reenvio',
  expired: 'expired: aviso vencido, não reenviado',
}

export interface DoseInstanceSnapshot {
  id: string
  status: string
  scheduled_for: string
  tolerance_minutes: number | null
}

export interface DlqEntryForDecision {
  notification_type: string
  created_at: string | null
}

export type DlqRetryDecision = { action: 'dispatch' } | { action: 'discard'; reason: DlqDiscardReason }

/**
 * Decide se a linha é reenviada. `doseInstances` = ocorrências do payload relidas no banco (só para
 * lembretes de dose; ausentes/apagadas ⇒ vencido). Sem `created_at` legível ⇒ vencido.
 */
export function decideDlqRetry(
  entry: DlqEntryForDecision,
  now: Date,
  doseInstances: DoseInstanceSnapshot[] = [],
): DlqRetryDecision {
  const kind = entry.notification_type
  if (!isRetryableKind(kind)) return { action: 'discard', reason: 'kind_not_retryable' }

  const nowMs = now.getTime()

  if (DOSE_REMINDER_KINDS.has(kind)) {
    const live = doseInstances.some((inst) => {
      if (inst.status !== 'pending') return false
      const schedMs = Date.parse(inst.scheduled_for)
      if (!Number.isFinite(schedMs)) return false
      const tolMs = Math.max(0, inst.tolerance_minutes ?? DEFAULT_TOLERANCE_MINUTES) * MINUTE_MS
      return nowMs <= schedMs + tolMs
    })
    return live ? { action: 'dispatch' } : { action: 'discard', reason: 'expired' }
  }

  const createdMs = entry.created_at ? Date.parse(entry.created_at) : NaN
  if (!Number.isFinite(createdMs)) return { action: 'discard', reason: 'expired' }
  return nowMs - createdMs <= DLQ_MAX_AGE_MS[kind] ? { action: 'dispatch' } : { action: 'discard', reason: 'expired' }
}

type PayloadLike = Record<string, unknown> | null | undefined

/** Ids de ocorrência do payload salvo: `doseInstanceIds` (single) ou `doses[].instanceId` (plano/misc). */
export function doseInstanceIdsOf(payload: PayloadLike): string[] {
  if (!payload) return []
  const direct = Array.isArray(payload.doseInstanceIds) ? payload.doseInstanceIds : null
  const fromDoses = Array.isArray(payload.doses)
    ? payload.doses.map((d) => (d && typeof d === 'object' ? (d as Record<string, unknown>).instanceId : undefined))
    : []
  const ids = (direct ?? fromDoses).filter((id): id is string => typeof id === 'string' && id.length > 0)
  return [...new Set(ids)]
}

/** Chave de assunto da identidade: tratamento → medicamento → ocorrências → ''. Nunca do protocolo vivo. */
export function dlqSubjectKey(payload: PayloadLike): string {
  if (!payload) return ''
  if (typeof payload.protocolId === 'string' && payload.protocolId) return `protocol:${payload.protocolId}`
  if (typeof payload.medicineName === 'string' && payload.medicineName.trim()) {
    return `medicine:${payload.medicineName.trim().toLowerCase()}`
  }
  const ids = doseInstanceIdsOf(payload)
  if (ids.length > 0) {
    const digest = createHash('sha256').update([...ids].sort().join(',')).digest('hex').slice(0, 32)
    return `doses:${digest}`
  }
  return ''
}

/** Copia o payload sem chaves `null`/`undefined` no topo (o contrato de metadados recusa null). */
export function stripNullish<T extends Record<string, unknown>>(payload: T): Partial<T> {
  const out: Partial<T> = {}
  for (const [k, v] of Object.entries(payload)) {
    if (v !== null && v !== undefined) (out as Record<string, unknown>)[k] = v
  }
  return out
}

const EXPO_TOKEN_RE = /(Expo(?:nent)?PushToken)\[[^\]]*\]/g
const APNS_HEX_TOKEN_RE = /\b[0-9a-fA-F]{64}\b/g

/** Mascara tokens de push (Expo e APNs hex) mantendo o resto da mensagem. */
export function maskPushTokens(message: string | null | undefined): string | null {
  if (message === null || message === undefined) return null
  return String(message).replace(EXPO_TOKEN_RE, '$1[***]').replace(APNS_HEX_TOKEN_RE, '***')
}

export const ErrorCategories = {
  NETWORK_ERROR: 'network_error',
  RATE_LIMIT: 'rate_limit',
  INVALID_CHAT: 'invalid_chat',
  MESSAGE_TOO_LONG: 'message_too_long',
  TELEGRAM_API_ERROR: 'telegram_api_error',
  TELEGRAM_400: 'telegram_400',
  TELEGRAM_401: 'telegram_401',
  TELEGRAM_403: 'telegram_403',
  TELEGRAM_404: 'telegram_404',
  UNKNOWN: 'unknown',
} as const

const TELEGRAM_ERROR_MAPPERS: Record<number, (msg: string) => string> = {
  400: (msg) => (msg.includes('too long') ? ErrorCategories.MESSAGE_TOO_LONG : ErrorCategories.TELEGRAM_400),
  401: () => ErrorCategories.TELEGRAM_401,
  403: (msg) => (msg.includes('blocked') || msg.includes('deactivated') ? ErrorCategories.INVALID_CHAT : ErrorCategories.TELEGRAM_403),
  404: () => ErrorCategories.TELEGRAM_404,
  429: () => ErrorCategories.RATE_LIMIT,
}

export interface DlqErrorLike {
  code?: unknown
  error_code?: unknown
  message?: unknown
}

export function categorizeError(error: DlqErrorLike | null | undefined): string {
  if (!error) return ErrorCategories.UNKNOWN
  const code = Number(error.code ?? error.error_code)
  const message = String(error.message ?? '').toLowerCase()
  if (code && TELEGRAM_ERROR_MAPPERS[code]) return TELEGRAM_ERROR_MAPPERS[code](message)
  if (code) return ErrorCategories.TELEGRAM_API_ERROR
  if (['etimedout', 'econnreset', 'enotfound', 'network error'].some((p) => message.includes(p))) {
    return ErrorCategories.NETWORK_ERROR
  }
  return ErrorCategories.UNKNOWN
}
