// Escritor ÚNICO de `failed_notification_queue` (ADR-136). Todo caminho que grava a DLQ — enqueue do
// dispatcher, reenvio automático, retry/discard do admin, retenção — passa por aqui; a política
// (tipos reenviáveis, validade, identidade, máscara) mora em `../dlq/dlqPolicy.ts`.
//
// Identidade da linha = correlation_id + user_id + notification_type + subject_key (constraint
// `uq_failed_notification_queue_identity`). `error_message` = erro de ENTRADA, imutável;
// `last_error_message` = último erro de reenvio.

import { randomUUID } from 'node:crypto'
import { createLogger } from '../../bot/logger.js'
import { addDays, getRawNow, getServerTimestamp } from '../../utils/dateUtils.js'
import {
  DLQStatus,
  DLQ_DEFAULT_MAX_RETRIES,
  DLQ_DISCARD_NOTES,
  DOSE_REMINDER_KINDS,
  categorizeError,
  decideDlqRetry,
  dlqSubjectKey,
  doseInstanceIdsOf,
  maskPushTokens,
  stripNullish,
  type DlqErrorLike,
  type DoseInstanceSnapshot,
} from '../dlq/dlqPolicy.js'

const logger = createLogger('DlqRepository')

const TABLE = 'failed_notification_queue'
const IDENTITY_CONFLICT = 'correlation_id,user_id,notification_type,subject_key'
const OPEN_OR_FAILED = [DLQStatus.PENDING, DLQStatus.RETRYING, DLQStatus.FAILED]
const CLOSED = [DLQStatus.RESOLVED, DLQStatus.DISCARDED, DLQStatus.FAILED]
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DOSE_LOOKUP_CHUNK = 200

interface SupabaseLike {
  from(table: string): any
}

export interface DlqEntry {
  id: string
  user_id: string
  notification_type: string
  notification_payload: Record<string, unknown> | null
  correlation_id: string | null
  retry_count: number | null
  max_retries: number | null
  status: string
  created_at: string | null
}

function errorMessageOf(error: DlqErrorLike | null | undefined): string {
  const msg = error?.message
  return typeof msg === 'string' && msg ? msg : 'Unknown error'
}

function errorCodeOf(error: DlqErrorLike | null | undefined): string | null {
  const code = error?.code ?? error?.error_code
  return code === undefined || code === null ? null : String(code)
}

async function _closeEntry(client: SupabaseLike, id: string, status: string, notes: string): Promise<boolean> {
  const { data, error } = await client
    .from(TABLE)
    .update({ status, resolved_at: getServerTimestamp(), resolution_notes: notes })
    .eq('id', id)
    .in('status', OPEN_OR_FAILED)
    .select('id')
  if (error) throw error
  return (data?.length ?? 0) > 0
}

export function createDlqRepository(client: SupabaseLike) {
  if (!client) throw new Error('createDlqRepository: client é obrigatório')

  return {
    /**
     * Grava a falha. Mesma identidade já gravada ⇒ nada muda (idempotente: o erro de entrada
     * fica o primeiro). Payload sem chaves nulas — o contrato de metadados recusa `null`.
     */
    async enqueue(
      notificationData: Record<string, unknown>,
      error: unknown,
      retryCount: number,
      correlationId?: string,
    ): Promise<void> {
      const payload = stripNullish(notificationData)
      const err = (error ?? null) as DlqErrorLike | null
      const protocolId = typeof payload.protocolId === 'string' && UUID_RE.test(payload.protocolId) ? payload.protocolId : null
      const corr = correlationId && UUID_RE.test(correlationId) ? correlationId : randomUUID()

      const { error: upsertError } = await client.from(TABLE).upsert(
        {
          user_id: payload.userId,
          protocol_id: protocolId,
          notification_type: payload.type,
          notification_payload: payload,
          subject_key: dlqSubjectKey(payload),
          error_code: errorCodeOf(err),
          error_message: maskPushTokens(errorMessageOf(err)),
          error_category: categorizeError(err),
          retry_count: retryCount,
          correlation_id: corr,
          status: DLQStatus.PENDING,
        },
        { onConflict: IDENTITY_CONFLICT, ignoreDuplicates: true },
      )
      if (upsertError) throw upsertError
    },

    async getById(id: string): Promise<DlqEntry | null> {
      const { data, error } = await client.from(TABLE).select('*').eq('id', id).maybeSingle()
      if (error) throw error
      return (data as DlqEntry | null) ?? null
    },

    async listRetryable(limit = 50): Promise<DlqEntry[]> {
      const { data, error } = await client
        .from(TABLE)
        .select('*')
        .in('status', [DLQStatus.PENDING, DLQStatus.RETRYING])
        .lt('retry_count', DLQ_DEFAULT_MAX_RETRIES)
        .order('created_at', { ascending: true })
        .limit(limit)
      if (error) throw error
      return (data as DlqEntry[] | null) ?? []
    },

    /** Ocorrências relidas no banco pelo id (R-299: nunca pelo protocolo vivo). */
    async fetchDoseInstances(ids: string[]): Promise<DoseInstanceSnapshot[]> {
      const out: DoseInstanceSnapshot[] = []
      for (let i = 0; i < ids.length; i += DOSE_LOOKUP_CHUNK) {
        const chunk = ids.slice(i, i + DOSE_LOOKUP_CHUNK)
        const { data, error } = await client
          .from('dose_instances')
          .select('id, status, scheduled_for, tolerance_minutes')
          .in('id', chunk)
        if (error) throw error
        out.push(...((data as DoseInstanceSnapshot[] | null) ?? []))
      }
      return out
    },

    /** true ⇔ a linha mudou (R-305: 0 linhas = alguém fechou antes). */
    markResolved: (id: string, notes: string) => _closeEntry(client, id, DLQStatus.RESOLVED, notes),

    markDiscarded: (id: string, notes: string) => _closeEntry(client, id, DLQStatus.DISCARDED, notes),

    /** Reenvio falhou: conta a tentativa e guarda o erro AO LADO do de entrada (que fica intacto). */
    async markRetryFailed(entry: DlqEntry, error: unknown): Promise<boolean> {
      const next = (entry.retry_count ?? 0) + 1
      const max = entry.max_retries ?? DLQ_DEFAULT_MAX_RETRIES
      const { data, error: updateError } = await client
        .from(TABLE)
        .update({
          retry_count: next,
          status: next >= max ? DLQStatus.FAILED : DLQStatus.RETRYING,
          updated_at: getServerTimestamp(),
          last_error_message: maskPushTokens(errorMessageOf(error as DlqErrorLike | null)),
        })
        .eq('id', entry.id)
        .in('status', OPEN_OR_FAILED)
        .select('id')
      if (updateError) throw updateError
      return (data?.length ?? 0) > 0
    },

    /** Retenção (FR-012): apaga linhas FECHADAS criadas há mais de `days` dias. Nunca pending/retrying. */
    async purgeClosed(days: number, now: Date = getRawNow()): Promise<number> {
      const cutoff = addDays(now, -days).toISOString()
      const { data, error } = await client
        .from(TABLE)
        .delete()
        .in('status', CLOSED)
        .lt('created_at', cutoff)
        .select('id')
      if (error) throw error
      return data?.length ?? 0
    },
  }
}

export type DlqRepository = ReturnType<typeof createDlqRepository>

export type DlqDispatch = (args: {
  userId: string
  kind: string
  data: Record<string, unknown>
  context: Record<string, unknown>
}) => Promise<{ success: boolean; errors?: Array<{ message?: string }> }>

export type DlqProcessOutcome = 'resolved' | 'discarded' | 'retry_failed' | 'stale'

async function _decideAndDispatch(entry: DlqEntry, repo: DlqRepository, dispatch: DlqDispatch, now: Date) {
  const payload = entry.notification_payload ?? {}
  const instances = DOSE_REMINDER_KINDS.has(entry.notification_type)
    ? await repo.fetchDoseInstances(doseInstanceIdsOf(payload))
    : []
  const decision = decideDlqRetry(entry, now, instances)
  if (decision.action === 'discard') return { decision, result: null }
  const result = await dispatch({
    userId: entry.user_id,
    kind: entry.notification_type,
    data: payload,
    context: {
      correlationId: entry.correlation_id || `dlq_retry_${entry.id}`,
      isRetry: true,
      details: { originalNotificationId: entry.id },
    },
  })
  return { decision, result }
}

/**
 * Ponto ÚNICO do reenvio (cron 11:00 e retry manual do admin): lista de tipos → validade → envio.
 * Vencido ou fora da lista ⇒ `discarded` com motivo, sem envio.
 */
export async function processDlqEntry(
  entry: DlqEntry,
  {
    repo,
    dispatch,
    now = getRawNow(),
    resolvedNotes,
  }: { repo: DlqRepository; dispatch: DlqDispatch; now?: Date; resolvedNotes: string },
): Promise<DlqProcessOutcome> {
  let attempt: Awaited<ReturnType<typeof _decideAndDispatch>>
  try {
    attempt = await _decideAndDispatch(entry, repo, dispatch, now)
  } catch (err) {
    // Erro antes ou durante o envio também conta tentativa; senão a linha volta a cada ciclo sem
    // nunca chegar a `failed`.
    return (await repo.markRetryFailed(entry, err)) ? 'retry_failed' : 'stale'
  }
  const { decision, result } = attempt

  if (decision.action === 'discard') {
    const changed = await repo.markDiscarded(entry.id, DLQ_DISCARD_NOTES[decision.reason])
    logger.info('[dlq] linha descartada sem envio', {
      entryId: entry.id,
      userId: entry.user_id,
      kind: entry.notification_type,
      reason: decision.reason,
      changed,
    })
    return changed ? 'discarded' : 'stale'
  }

  if (!result) return 'stale'
  if (result.success) {
    return (await repo.markResolved(entry.id, resolvedNotes)) ? 'resolved' : 'stale'
  }
  return (await repo.markRetryFailed(entry, result.errors?.[0] ?? null)) ? 'retry_failed' : 'stale'
}
