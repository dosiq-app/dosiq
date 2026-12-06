// Leitura dos recibos do Expo Push.
//
// O ticket devolvido no envio só diz que o Expo ACEITOU a mensagem; se o aparelho ainda existe só
// aparece no recibo, consultado depois. `DeviceNotRegistered` no recibo = app desinstalado ou token
// rotacionado — o token está morto e segue recebendo envios até ser desativado.
//
// Regras:
//   - Desativa pelo `deviceId` que o PRÓPRIO servidor gravou junto do ticket no `notification_log`,
//     nunca por token ecoado no recibo (entrada de terceiro).
//   - Só `DeviceNotRegistered` desativa. Qualquer outro erro de recibo é transitório ou de
//     configuração e só vai para o log.
//   - Quem desativa recebe o instante do envio: aparelho que se registrou DEPOIS dele provou estar
//     vivo e não é tocado.
//
// Janela fixa now−120..now−60 min, rodando 1×/hora: cada ticket é conferido uma vez, sem coluna de
// controle. O recibo fica pronto em minutos e disponível por 24 h.

import { addMinutes, getServerTimestamp } from '../../utils/dateUtils.js'

export const RECEIPT_WINDOW = { fromMin: 120, toMin: 60 } as const

const PAGE_SIZE = 1000

interface LogRow {
  id: string
  created_at: string
  channels: Array<{ channel?: string; tickets?: unknown }> | null
}

interface QueryResult<T> {
  data: T | null
  error: { message: string } | null
}

interface LogQuery extends PromiseLike<QueryResult<LogRow[]>> {
  select(cols: string): LogQuery
  gte(col: string, v: string): LogQuery
  lt(col: string, v: string): LogQuery
  order(col: string, opts?: { ascending?: boolean }): LogQuery
  range(from: number, to: number): LogQuery
}

/** Recorte do cliente supabase-js que o job usa; o tipo completo do SDK estoura a inferência. */
export interface SupabaseLike {
  from(table: string): unknown
}

export interface ExpoReceipt {
  status: string
  message?: string
  details?: { error?: string }
}

export interface ExpoReceiptsClient {
  chunkPushNotificationReceiptIds(ids: string[]): string[][]
  getPushNotificationReceiptsAsync(ids: string[]): Promise<Record<string, ExpoReceipt>>
}

interface Logger {
  info(msg: string, ctx?: Record<string, unknown>): void
  error(msg: string, err?: unknown, ctx?: Record<string, unknown>): void
}

export interface CheckExpoReceiptsParams {
  client: SupabaseLike
  expoClient: ExpoReceiptsClient
  /** Desativa o aparelho se ainda ativo e não visto depois de `sentAt`. `true` = desativou. */
  deactivate(deviceId: string, sentAt: string): Promise<boolean>
  now: Date
  logger: Logger
  correlationId: string
  pageSize?: number
}

export interface CheckExpoReceiptsResult {
  logs: number
  tickets: number
  dead: number
  deactivated: number
  failedChunks: number
}

interface TicketRef {
  deviceId: string
  sentAt: string
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

/** Tickets aceitos pelo Expo, com o aparelho gravado no envio. Log antigo (sem `deviceId`) fica de fora. */
function collectTickets(rows: LogRow[], into: Map<string, TicketRef>): void {
  for (const row of rows) {
    for (const ch of row.channels ?? []) {
      if (ch?.channel !== 'mobile_push' || !Array.isArray(ch.tickets)) continue
      for (const t of ch.tickets) {
        if (!isRecord(t) || t.status !== 'ok') continue
        if (typeof t.id !== 'string' || typeof t.deviceId !== 'string') continue
        into.set(t.id, { deviceId: t.deviceId, sentAt: row.created_at })
      }
    }
  }
}

async function readWindow(client: SupabaseLike, from: string, to: string, pageSize: number): Promise<LogRow[]> {
  const all: LogRow[] = []
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await (client.from('notification_log') as LogQuery)
      .select('id, created_at, channels')
      .gte('created_at', from)
      .lt('created_at', to)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (error) throw new Error(`[checkExpoReceipts] leitura do notification_log: ${error.message}`)
    const page = data ?? []
    all.push(...page)
    if (page.length < pageSize) return all
  }
}

/** Aparelho → envio mais recente com recibo `DeviceNotRegistered`. */
async function findDeadDevices(
  params: CheckExpoReceiptsParams,
  tickets: Map<string, TicketRef>
): Promise<{ dead: Map<string, string>; failedChunks: number }> {
  const { expoClient, logger, correlationId } = params
  const dead = new Map<string, string>()
  let failedChunks = 0

  for (const chunk of expoClient.chunkPushNotificationReceiptIds([...tickets.keys()])) {
    let receipts: Record<string, ExpoReceipt>
    try {
      receipts = await expoClient.getPushNotificationReceiptsAsync(chunk)
    } catch (err) {
      failedChunks++
      logger.error('[expo_receipts] falha ao ler lote de recibos (segue para o próximo)', err, { correlationId, size: chunk.length })
      continue
    }
    for (const [ticketId, receipt] of Object.entries(receipts ?? {})) {
      if (receipt?.status !== 'error') continue
      const code = receipt.details?.error
      const ref = tickets.get(ticketId)
      if (!ref) continue
      if (code !== 'DeviceNotRegistered') {
        logger.info('[expo_receipts] recibo com erro (sem desativação)', { correlationId, code })
        continue
      }
      const prev = dead.get(ref.deviceId)
      if (!prev || Date.parse(ref.sentAt) > Date.parse(prev)) dead.set(ref.deviceId, ref.sentAt)
    }
  }
  return { dead, failedChunks }
}

export async function checkExpoReceipts(params: CheckExpoReceiptsParams): Promise<CheckExpoReceiptsResult> {
  const { client, now, logger, correlationId, deactivate } = params
  const from = addMinutes(-RECEIPT_WINDOW.fromMin, now).toISOString()
  const to = addMinutes(-RECEIPT_WINDOW.toMin, now).toISOString()

  const rows = await readWindow(client, from, to, params.pageSize ?? PAGE_SIZE)
  const tickets = new Map<string, TicketRef>()
  collectTickets(rows, tickets)

  const result: CheckExpoReceiptsResult = { logs: rows.length, tickets: tickets.size, dead: 0, deactivated: 0, failedChunks: 0 }
  if (tickets.size === 0) {
    logger.info('[expo_receipts] nada a conferir', { correlationId, logs: rows.length })
    return result
  }

  const { dead, failedChunks } = await findDeadDevices(params, tickets)
  result.dead = dead.size
  result.failedChunks = failedChunks

  for (const [deviceId, sentAt] of dead) {
    try {
      if (await deactivate(deviceId, sentAt)) result.deactivated++
    } catch (err) {
      logger.error('[expo_receipts] falha ao desativar aparelho', err, { correlationId, deviceId })
    }
  }

  logger.info('[expo_receipts] concluído', { correlationId, ...result })
  return result
}

interface DeviceUpdate extends PromiseLike<QueryResult<Array<{ id: string }>>> {
  eq(col: string, v: unknown): DeviceUpdate
  lt(col: string, v: string): DeviceUpdate
  select(cols: string): DeviceUpdate
}

interface DevicesTable {
  update(values: Record<string, unknown>): DeviceUpdate
}

/**
 * Desativa o aparelho cujo recibo voltou `DeviceNotRegistered`. Só age se ele segue ativo e NÃO foi
 * visto depois do envio: registro posterior prova token vivo — ou a linha foi reatribuída a outra
 * conta pelo ON CONFLICT do registro. `true` = desativou.
 */
export async function deactivateDeadDevice(client: SupabaseLike, deviceId: string, sentAt: string): Promise<boolean> {
  const { data, error } = await (client.from('notification_devices') as DevicesTable)
    .update({ is_active: false, updated_at: getServerTimestamp() })
    .eq('id', deviceId)
    .eq('is_active', true)
    .lt('last_seen_at', sentAt)
    .select('id')
  if (error) throw new Error(`[checkExpoReceipts] desativação do aparelho: ${error.message}`)
  return (data?.length ?? 0) > 0
}
