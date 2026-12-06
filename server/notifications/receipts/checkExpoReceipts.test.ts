import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  checkExpoReceipts,
  deactivateDeadDevice,
  RECEIPT_WINDOW,
  type CheckExpoReceiptsParams,
  type ExpoReceipt,
} from './checkExpoReceipts.js'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

type Call = [string, unknown[]]

/** Cliente com FILA de páginas: cada `await` da cadeia consome a próxima. */
function makeQueueClient(queue: Array<{ data: unknown; error: unknown }>) {
  const calls: Call[] = []
  const record = (name: string) => (...args: unknown[]) => {
    calls.push([name, args])
    return builder
  }
  const builder: Record<string, unknown> = {
    select: record('select'),
    gte: record('gte'),
    lt: record('lt'),
    order: record('order'),
    range: record('range'),
    then: (resolve: (v: unknown) => unknown) => resolve(queue.shift() ?? { data: [], error: null }),
  }
  const from = vi.fn((table: string) => {
    calls.push(['from', [table]])
    return builder
  })
  return { client: { from }, calls }
}

const NOW = new Date('2026-12-06T14:30:00.000Z')
const SENT = '2026-12-06T13:00:00.000+00:00'
const DEV_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const DEV_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function log(tickets: unknown[], created_at = SENT, channel = 'mobile_push') {
  return { id: crypto.randomUUID(), created_at, channels: [{ channel, status: 'enviada', tickets }] }
}

type Receipts = Record<string, ExpoReceipt>

function makeExpo(receipts: Receipts | Error | Array<Receipts | Error>) {
  const queue = Array.isArray(receipts) ? [...receipts] : [receipts]
  return {
    chunkPushNotificationReceiptIds: vi.fn((ids: string[]) => {
      const out: string[][] = []
      for (let i = 0; i < ids.length; i += 2) out.push(ids.slice(i, i + 2))
      return out
    }),
    getPushNotificationReceiptsAsync: vi.fn(async (_ids: string[]): Promise<Receipts> => {
      const next = queue.length > 1 ? queue.shift() : queue[0]
      if (next instanceof Error) throw next
      return next ?? {}
    }),
  }
}

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

function deps(
  pages: Array<{ data: unknown; error: unknown }>,
  expo: ReturnType<typeof makeExpo>,
  deactivate = vi.fn(async (_deviceId: string, _sentAt: string) => true),
) {
  const { client, calls } = makeQueueClient(pages)
  const args: CheckExpoReceiptsParams = { client, expoClient: expo, deactivate, now: NOW, logger, correlationId: 'c', pageSize: 2 }
  return { calls, deactivate, args }
}

describe('checkExpoReceipts (PO-138-11)', () => {
  it('janela de leitura = now−120 min .. now−60 min, paginada', async () => {
    const { calls, args } = deps([{ data: [], error: null }], makeExpo({}))
    await checkExpoReceipts(args)
    const gte = calls.find(([n]) => n === 'gte')![1]
    const lt = calls.find(([n]) => n === 'lt')![1]
    expect(gte).toEqual(['created_at', new Date(NOW.getTime() - RECEIPT_WINDOW.fromMin * 60_000).toISOString()])
    expect(lt).toEqual(['created_at', new Date(NOW.getTime() - RECEIPT_WINDOW.toMin * 60_000).toISOString()])
    expect(RECEIPT_WINDOW).toEqual({ fromMin: 120, toMin: 60 })
  })

  it('DeviceNotRegistered ⇒ desativa pelo deviceId gravado, com o instante do envio', async () => {
    const expo = makeExpo({
      t1: { status: 'error', message: 'ExponentPushToken[x] is not registered', details: { error: 'DeviceNotRegistered' } },
      t2: { status: 'ok' },
    })
    const { args, deactivate } = deps(
      [{ data: [log([{ id: 't1', status: 'ok', deviceId: DEV_A }, { id: 't2', status: 'ok', deviceId: DEV_B }])], error: null }],
      expo,
    )
    const out = await checkExpoReceipts(args)
    expect(deactivate).toHaveBeenCalledTimes(1)
    expect(deactivate).toHaveBeenCalledWith(DEV_A, SENT)
    expect(out).toMatchObject({ tickets: 2, dead: 1, deactivated: 1, failedChunks: 0 })
  })

  it('recibo ok, ausente ou com erro transitório ⇒ nada desativado', async () => {
    const expo = makeExpo({
      t1: { status: 'ok' },
      t2: { status: 'error', details: { error: 'MessageRateExceeded' } },
      t3: { status: 'error', details: { error: 'InvalidCredentials' } },
    })
    const { args, deactivate } = deps(
      [{
        data: [log([
          { id: 't1', status: 'ok', deviceId: DEV_A },
          { id: 't2', status: 'ok', deviceId: DEV_A },
          { id: 't3', status: 'ok', deviceId: DEV_B },
          { id: 't4', status: 'ok', deviceId: DEV_B },
        ])],
        error: null,
      }],
      expo,
    )
    await checkExpoReceipts(args)
    expect(deactivate).not.toHaveBeenCalled()
  })

  it('ticket sem deviceId (log anterior ao deploy), ticket de erro ou sem id ⇒ ignorado, sem consulta ao Expo', async () => {
    const expo = makeExpo({})
    const { args } = deps(
      [{
        data: [
          log([{ id: 't1', status: 'ok' }]),
          log([{ status: 'error', deviceId: DEV_A }, { id: 't2', status: 'error', deviceId: DEV_A }]),
          log([{ id: 't3', status: 'ok', deviceId: DEV_A }], SENT, 'telegram'),
          { id: 'x', created_at: SENT, channels: null },
        ],
        error: null,
      }],
      expo,
    )
    const out = await checkExpoReceipts(args)
    expect(expo.getPushNotificationReceiptsAsync).not.toHaveBeenCalled()
    expect(out.tickets).toBe(0)
  })

  it('mesmo aparelho morto em N tickets ⇒ 1 desativação, com o envio mais recente', async () => {
    const later = '2026-12-06T13:20:00.000+00:00'
    const dead = { status: 'error', details: { error: 'DeviceNotRegistered' } }
    const expo = makeExpo({ t1: dead, t2: dead })
    const { args, deactivate } = deps(
      [{
        data: [log([{ id: 't1', status: 'ok', deviceId: DEV_A }]), log([{ id: 't2', status: 'ok', deviceId: DEV_A }], later)],
        error: null,
      }],
      expo,
    )
    await checkExpoReceipts(args)
    expect(deactivate).toHaveBeenCalledTimes(1)
    expect(deactivate).toHaveBeenCalledWith(DEV_A, later)
  })

  it('falha num lote do Expo não derruba os outros nem o job', async () => {
    const dead = { status: 'error', details: { error: 'DeviceNotRegistered' } }
    const expo = makeExpo([new Error('503'), { t3: dead }])
    const { args, deactivate } = deps(
      [{
        data: [log([
          { id: 't1', status: 'ok', deviceId: DEV_A },
          { id: 't2', status: 'ok', deviceId: DEV_A },
          { id: 't3', status: 'ok', deviceId: DEV_B },
        ])],
        error: null,
      }],
      expo,
    )
    const out = await checkExpoReceipts(args)
    expect(out.failedChunks).toBe(1)
    expect(deactivate).toHaveBeenCalledWith(DEV_B, SENT)
    expect(logger.error).toHaveBeenCalled()
  })

  it('desativação recusada (aparelho re-registrou depois do envio) não conta como desativado', async () => {
    const dead = { status: 'error', details: { error: 'DeviceNotRegistered' } }
    const { args } = deps(
      [{ data: [log([{ id: 't1', status: 'ok', deviceId: DEV_A }])], error: null }],
      makeExpo({ t1: dead }),
      vi.fn(async (_deviceId: string, _sentAt: string) => false),
    )
    const out = await checkExpoReceipts(args)
    expect(out).toMatchObject({ dead: 1, deactivated: 0 })
  })

  it('pagina até a página vir incompleta (AP-186)', async () => {
    const { args, calls } = deps(
      [
        { data: [log([]), log([])], error: null },
        { data: [log([{ id: 't9', status: 'ok', deviceId: DEV_A }])], error: null },
      ],
      makeExpo({}),
    )
    const out = await checkExpoReceipts(args)
    expect(calls.filter(([n]) => n === 'range').map(([, a]) => a)).toEqual([[0, 1], [2, 3]])
    expect(out).toMatchObject({ logs: 3, tickets: 1 })
  })

  it('erro de leitura do log ⇒ lança (runJob isola e reporta)', async () => {
    const { args } = deps([{ data: null, error: { message: 'boom' } }], makeExpo({}))
    await expect(checkExpoReceipts(args)).rejects.toThrow('boom')
  })
})

describe('deactivateDeadDevice', () => {
  function makeUpdateClient(result: { data: unknown; error: unknown }) {
    const calls: Call[] = []
    const record = (name: string) => (...args: unknown[]) => {
      calls.push([name, args])
      return builder
    }
    const builder: Record<string, unknown> = {
      update: record('update'),
      eq: record('eq'),
      lt: record('lt'),
      select: record('select'),
      then: (resolve: (v: unknown) => unknown) => resolve(result),
    }
    return { client: { from: vi.fn((t: string) => { calls.push(['from', [t]]); return builder }) }, calls }
  }

  it('UPDATE por id, só se ativo e não visto depois do envio', async () => {
    const { client, calls } = makeUpdateClient({ data: [{ id: DEV_A }], error: null })
    await expect(deactivateDeadDevice(client, DEV_A, SENT)).resolves.toBe(true)
    expect(calls).toContainEqual(['from', ['notification_devices']])
    expect((calls.find(([n]) => n === 'update')![1][0] as Record<string, unknown>).is_active).toBe(false)
    const filters = calls.filter(([n]) => n === 'eq' || n === 'lt').map(([n, a]) => [n, ...a])
    expect(filters).toEqual([
      ['eq', 'id', DEV_A],
      ['eq', 'is_active', true],
      ['lt', 'last_seen_at', SENT],
    ])
  })

  it('nenhuma linha afetada (re-registrou depois / já inativo) ⇒ false', async () => {
    const { client } = makeUpdateClient({ data: [], error: null })
    await expect(deactivateDeadDevice(client, DEV_A, SENT)).resolves.toBe(false)
  })

  it('erro do banco ⇒ lança (o job loga e segue)', async () => {
    const { client } = makeUpdateClient({ data: null, error: { message: 'x' } })
    await expect(deactivateDeadDevice(client, DEV_A, SENT)).rejects.toThrow('x')
  })
})
