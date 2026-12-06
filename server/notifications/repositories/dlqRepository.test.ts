import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDlqRepository, processDlqEntry, type DlqEntry } from './dlqRepository.js'

vi.mock('../../bot/logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

type Call = [string, unknown[]]

/** Cliente com FILA de resultados: cada cadeia termina num `await` que consome o próximo item. */
function makeQueueClient(queue: Array<{ data: unknown; error: unknown }>) {
  const calls: Call[] = []
  const record = (name: string) => (...args: unknown[]) => {
    calls.push([name, args])
    return builder
  }
  const builder: Record<string, unknown> = {
    select: record('select'),
    insert: record('insert'),
    upsert: record('upsert'),
    update: record('update'),
    delete: record('delete'),
    eq: record('eq'),
    in: record('in'),
    lt: record('lt'),
    order: record('order'),
    limit: record('limit'),
    maybeSingle: record('maybeSingle'),
    then: (resolve: (v: unknown) => unknown) => resolve(queue.shift() ?? { data: [], error: null }),
  }
  const from = vi.fn((table: string) => {
    calls.push(['from', [table]])
    return builder
  })
  return { client: { from }, calls }
}

const argsOf = (calls: Call[], name: string) => calls.filter(([n]) => n === name).map(([, a]) => a)

const CORR = '11111111-1111-4111-8111-111111111111'
const USER = '22222222-2222-4222-8222-222222222222'
const NOW = new Date('2026-12-06T14:00:00.000Z')

describe('enqueue (escritor único)', () => {
  it('payload com protocolId null não leva a chave; identidade com assunto; erro mascarado (PO-138-1, PO-SEC-138-4)', async () => {
    const { client, calls } = makeQueueClient([{ data: null, error: null }])
    await createDlqRepository(client).enqueue(
      { userId: USER, protocolId: null, type: 'stock_alert', medicineName: 'Losartana', currentStock: 2 },
      { message: 'Expo 503 para ExponentPushToken[abc]' },
      1,
      CORR,
    )
    const [row, opts] = argsOf(calls, 'upsert')[0] as [Record<string, any>, Record<string, unknown>]
    expect(row.notification_payload).not.toHaveProperty('protocolId')
    expect(row.protocol_id).toBeNull()
    expect(row.subject_key).toBe('medicine:losartana')
    expect(row.error_message).toBe('Expo 503 para ExponentPushToken[***]')
    expect(row.correlation_id).toBe(CORR)
    expect(row.status).toBe('pending')
    expect(opts).toEqual({ onConflict: 'correlation_id,user_id,notification_type,subject_key', ignoreDuplicates: true })
  })

  it('duas falhas do mesmo disparo com assuntos distintos ⇒ duas identidades distintas (PO-138-3)', async () => {
    const { client, calls } = makeQueueClient([{ data: null, error: null }, { data: null, error: null }])
    const repo = createDlqRepository(client)
    await repo.enqueue({ userId: USER, type: 'stock_alert', medicineName: 'A' }, { message: 'x' }, 1, CORR)
    await repo.enqueue({ userId: USER, type: 'stock_alert', medicineName: 'B' }, { message: 'x' }, 1, CORR)
    const rows = argsOf(calls, 'upsert').map((a) => a[0] as Record<string, unknown>)
    expect(rows.map((r) => r.correlation_id)).toEqual([CORR, CORR])
    expect(new Set(rows.map((r) => r.subject_key)).size).toBe(2)
  })

  it('a mesma notificação de novo mantém a identidade (idempotente pelo ignoreDuplicates)', async () => {
    const { client, calls } = makeQueueClient([{ data: null, error: null }, { data: null, error: null }])
    const repo = createDlqRepository(client)
    const data = { userId: USER, type: 'stock_alert', medicineName: 'A' }
    await repo.enqueue(data, { message: 'x' }, 1, CORR)
    await repo.enqueue(data, { message: 'y' }, 1, CORR)
    const [a, b] = argsOf(calls, 'upsert').map((x) => x[0] as Record<string, unknown>)
    expect([a.correlation_id, a.user_id, a.notification_type, a.subject_key]).toEqual([b.correlation_id, b.user_id, b.notification_type, b.subject_key])
  })

  it('protocolId não-uuid não vai para a FK; correlationId ausente ganha uuid', async () => {
    const { client, calls } = makeQueueClient([{ data: null, error: null }])
    await createDlqRepository(client).enqueue({ userId: USER, type: 'dose_reminder', protocolId: 'nao-uuid' }, null, 1)
    const row = argsOf(calls, 'upsert')[0][0] as Record<string, any>
    expect(row.protocol_id).toBeNull()
    expect(row.correlation_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(row.error_message).toBe('Unknown error')
    expect(row.error_category).toBe('unknown')
  })

  it('erro do banco propaga', async () => {
    const { client } = makeQueueClient([{ data: null, error: new Error('db') }])
    await expect(createDlqRepository(client).enqueue({ userId: USER, type: 'stock_alert' }, null, 1, CORR)).rejects.toThrow('db')
  })
})

describe('markRetryFailed (PO-138-2)', () => {
  it('erro novo vai em last_error_message; error_message (entrada) não é tocado', async () => {
    const { client, calls } = makeQueueClient([{ data: [{ id: 'e1' }], error: null }])
    const entry = { id: 'e1', retry_count: 1, max_retries: 3 } as DlqEntry
    const changed = await createDlqRepository(client).markRetryFailed(entry, { message: 'falhou de novo ExpoPushToken[q]' })
    const patch = argsOf(calls, 'update')[0][0] as Record<string, unknown>
    expect(changed).toBe(true)
    expect(patch).not.toHaveProperty('error_message')
    expect(patch.last_error_message).toBe('falhou de novo ExpoPushToken[***]')
    expect(patch.retry_count).toBe(2)
    expect(patch.status).toBe('retrying')
  })

  it('na última tentativa vira failed; 0 linhas ⇒ false (R-305)', async () => {
    const { client, calls } = makeQueueClient([{ data: [], error: null }])
    const changed = await createDlqRepository(client).markRetryFailed({ id: 'e1', retry_count: 2, max_retries: 3 } as DlqEntry, null)
    expect((argsOf(calls, 'update')[0][0] as Record<string, unknown>).status).toBe('failed')
    expect(changed).toBe(false)
  })
})

describe('purgeClosed (PO-SEC-138-3)', () => {
  it('apaga só fechadas criadas antes do corte; nunca pending/retrying', async () => {
    const { client, calls } = makeQueueClient([{ data: [{ id: 'a' }, { id: 'b' }], error: null }])
    const n = await createDlqRepository(client).purgeClosed(30, NOW)
    expect(n).toBe(2)
    expect(argsOf(calls, 'delete')).toHaveLength(1)
    const statuses = argsOf(calls, 'in')[0][1] as string[]
    expect(statuses.sort()).toEqual(['discarded', 'failed', 'resolved'])
    expect(statuses).not.toContain('pending')
    expect(statuses).not.toContain('retrying')
    expect(argsOf(calls, 'lt')[0]).toEqual(['created_at', '2026-11-06T14:00:00.000Z'])
  })
})

describe('processDlqEntry (reenvio)', () => {
  const base: DlqEntry = {
    id: 'e1',
    user_id: USER,
    notification_type: 'stock_alert',
    notification_payload: { userId: USER, protocolId: null, type: 'stock_alert', medicineName: 'A' },
    correlation_id: CORR,
    retry_count: 0,
    max_retries: 3,
    status: 'pending',
    created_at: '2026-12-06T10:00:00.000Z',
  }

  it('stock_alert e adherence_report salvos com protocolId null são despachados e resolvidos (PO-138-1)', async () => {
    for (const kind of ['stock_alert', 'adherence_report']) {
      const { client, calls } = makeQueueClient([{ data: [{ id: 'e1' }], error: null }])
      const dispatch = vi.fn(async () => ({ success: true }))
      const out = await processDlqEntry(
        { ...base, notification_type: kind },
        { repo: createDlqRepository(client), dispatch, now: NOW, resolvedNotes: 'auto' },
      )
      expect(out).toBe('resolved')
      expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ kind, data: base.notification_payload }))
      expect((argsOf(calls, 'update')[0][0] as Record<string, unknown>).status).toBe('resolved')
    }
  })

  it('tipo fora da lista ⇒ discarded kind_not_retryable, zero dispatch (PO-SEC-138-2)', async () => {
    const { client, calls } = makeQueueClient([{ data: [{ id: 'e1' }], error: null }])
    const dispatch = vi.fn()
    const out = await processDlqEntry(
      { ...base, notification_type: 'dlq_digest' },
      { repo: createDlqRepository(client), dispatch, now: NOW, resolvedNotes: 'auto' },
    )
    expect(out).toBe('discarded')
    expect(dispatch).not.toHaveBeenCalled()
    const patch = argsOf(calls, 'update')[0][0] as Record<string, unknown>
    expect(patch.status).toBe('discarded')
    expect(patch.resolution_notes).toMatch(/^kind_not_retryable/)
  })

  it('estoque vencido ⇒ discarded expired, zero dispatch (PO-138-12)', async () => {
    const { client, calls } = makeQueueClient([{ data: [{ id: 'e1' }], error: null }])
    const dispatch = vi.fn()
    const out = await processDlqEntry(
      { ...base, created_at: '2026-12-05T14:00:00.000Z' },
      { repo: createDlqRepository(client), dispatch, now: NOW, resolvedNotes: 'auto' },
    )
    expect(out).toBe('discarded')
    expect(dispatch).not.toHaveBeenCalled()
    expect((argsOf(calls, 'update')[0][0] as Record<string, unknown>).resolution_notes).toMatch(/^expired/)
  })

  it('lembrete relê a ocorrência: além da tolerância ⇒ discarded; dentro ⇒ dispatch (PO-138-12)', async () => {
    const reminder = {
      ...base,
      notification_type: 'dose_reminder',
      notification_payload: { userId: USER, type: 'dose_reminder', doseInstanceIds: ['i1'] },
    }
    const late = makeQueueClient([
      { data: [{ id: 'i1', status: 'pending', scheduled_for: '2026-12-05T18:00:00.000Z', tolerance_minutes: 120 }], error: null },
      { data: [{ id: 'e1' }], error: null },
    ])
    const d1 = vi.fn()
    expect(await processDlqEntry(reminder, { repo: createDlqRepository(late.client), dispatch: d1, now: NOW, resolvedNotes: 'auto' })).toBe('discarded')
    expect(d1).not.toHaveBeenCalled()
    expect(argsOf(late.calls, 'in')[0]).toEqual(['id', ['i1']])

    const fresh = makeQueueClient([
      { data: [{ id: 'i1', status: 'pending', scheduled_for: '2026-12-06T13:30:00.000Z', tolerance_minutes: 120 }], error: null },
      { data: [{ id: 'e1' }], error: null },
    ])
    const d2 = vi.fn(async () => ({ success: true }))
    expect(await processDlqEntry(reminder, { repo: createDlqRepository(fresh.client), dispatch: d2, now: NOW, resolvedNotes: 'auto' })).toBe('resolved')
    expect(d2).toHaveBeenCalledTimes(1)
  })

  it('envio falho ⇒ retry_failed com o erro mais recente ao lado do original (PO-138-2)', async () => {
    const { client, calls } = makeQueueClient([{ data: [{ id: 'e1' }], error: null }])
    const dispatch = vi.fn(async () => ({ success: false, errors: [{ message: 'Expo 503' }] }))
    const out = await processDlqEntry(base, { repo: createDlqRepository(client), dispatch, now: NOW, resolvedNotes: 'auto' })
    expect(out).toBe('retry_failed')
    const patch = argsOf(calls, 'update')[0][0] as Record<string, unknown>
    expect(patch.last_error_message).toBe('Expo 503')
    expect(patch).not.toHaveProperty('error_message')
  })

  it('leitura da ocorrência ou dispatch que lança conta tentativa (não fica preso em pending)', async () => {
    const reminder = { ...base, notification_type: 'dose_reminder', notification_payload: { doseInstanceIds: ['i1'] } }
    const readFail = makeQueueClient([{ data: null, error: new Error('db fora') }, { data: [{ id: 'e1' }], error: null }])
    const d1 = vi.fn()
    expect(await processDlqEntry(reminder, { repo: createDlqRepository(readFail.client), dispatch: d1, now: NOW, resolvedNotes: 'auto' })).toBe('retry_failed')
    expect(d1).not.toHaveBeenCalled()
    expect((argsOf(readFail.calls, 'update')[0][0] as Record<string, unknown>).last_error_message).toBe('db fora')

    const throwing = makeQueueClient([{ data: [{ id: 'e1' }], error: null }])
    const d2 = vi.fn(async () => { throw new Error('canal explodiu') })
    expect(await processDlqEntry(base, { repo: createDlqRepository(throwing.client), dispatch: d2, now: NOW, resolvedNotes: 'auto' })).toBe('retry_failed')
    expect((argsOf(throwing.calls, 'update')[0][0] as Record<string, unknown>).retry_count).toBe(1)
  })

  it('linha fechada por outro no meio ⇒ stale', async () => {
    const { client } = makeQueueClient([{ data: [], error: null }])
    const dispatch = vi.fn(async () => ({ success: true }))
    expect(await processDlqEntry(base, { repo: createDlqRepository(client), dispatch, now: NOW, resolvedNotes: 'auto' })).toBe('stale')
  })
})
