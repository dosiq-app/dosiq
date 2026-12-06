// Tests — markMissedDueInstances (sweep, writer #3) + re-anchor de missed (F2.5).
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createDoseInstanceRepository } from '../createDoseInstanceRepository'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

/**
 * Mock client com FILA de resultados: cada cadeia encadeável termina num `await`
 * (thenable) que consome o próximo resultado da fila, na ordem das queries.
 */
function makeQueueClient(queue: any[]) {
  const calls: any[] = []
  const builder = {
    select: vi.fn(() => builder),
    update: vi.fn((...a: any[]) => { calls.push(['update', a]); return builder }),
    eq: vi.fn((...a: any[]) => { calls.push(['eq', a]); return builder }),
    in: vi.fn((...a: any[]) => { calls.push(['in', a]); return builder }),
    lt: vi.fn(() => builder),
    gt: vi.fn(() => builder),
    gte: vi.fn(() => builder),
    lte: vi.fn(() => builder),
    order: vi.fn(() => builder),
    range: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    then: (resolve: any) => resolve(queue.shift() ?? { data: [], error: null }),
  }
  const client = { from: vi.fn(() => builder), _calls: calls }
  return client as any
}

// 06/12 03:00 em São Paulo (UTC-3) — horário da varredura do gerador.
const NOW = '2026-12-06T06:00:00.000Z'
const U_SP = 'user-sp'
const U_LIS = 'user-lisboa'
const U_NONE = 'user-sem-settings'

describe('markMissedDueInstances (sweep)', () => {
  it('fecha só doses do dia local anterior, no fuso de cada usuária (AC-2.1/2.2/2.4)', async () => {
    const candidates = [
      // 05/12 23:30 SP, tol 120 → dia virou e tolerância expirou → due
      { id: 'a', user_id: U_SP, scheduled_for: '2026-12-06T02:30:00Z', tolerance_minutes: 120 },
      // 06/12 00:30 SP, tol 60 → tolerância expirou mas é HOJE → fica pending
      { id: 'b', user_id: U_SP, scheduled_for: '2026-12-06T03:30:00Z', tolerance_minutes: 60 },
      // 06/12 03:30 em Lisboa (UTC+0), tol 60 → hoje em Lisboa → fica
      { id: 'c', user_id: U_LIS, scheduled_for: '2026-12-06T03:30:00Z', tolerance_minutes: 60 },
      // 05/12 22:00 em Lisboa → dia de Lisboa virou → due
      { id: 'd', user_id: U_LIS, scheduled_for: '2026-12-05T22:00:00Z', tolerance_minutes: 60 },
      // sem user_settings → São Paulo: 05/12 20:00 SP → due
      { id: 'e', user_id: U_NONE, scheduled_for: '2026-12-05T23:00:00Z', tolerance_minutes: 60 },
      // tolerância ainda aberta → nem entra nos candidatos
      { id: 'f', user_id: U_SP, scheduled_for: '2026-12-06T05:30:00Z', tolerance_minutes: 120 },
    ]
    const queue = [
      { data: candidates, error: null }, // página única do SELECT
      { data: [{ user_id: U_SP, timezone: 'America/Sao_Paulo' }, { user_id: U_LIS, timezone: 'Europe/Lisbon' }], error: null },
      { data: [{ id: 'a' }, { id: 'd' }, { id: 'e' }], error: null }, // UPDATE
    ]
    const client = makeQueueClient(queue)
    const repo = createDoseInstanceRepository({ client })

    const missed = await repo.markMissedDueInstances({ now: NOW })
    expect(missed).toBe(3)
    expect(client.from.mock.calls.map((c: any[]) => c[0])).toEqual(['dose_instances', 'user_settings', 'dose_instances'])
    // Fusos buscados só para as usuárias com candidata (f não é candidata; U_SP aparece 1×).
    const tzIn = client._calls.find(([n, a]: [string, any[]]) => n === 'in' && a[0] === 'user_id')
    expect(tzIn[1][1].sort()).toEqual([U_LIS, U_NONE, U_SP].sort())
    // UPDATE reafirma status pending (guard de corrida, AP-185) e filtra os ids due.
    const updateEq = client._calls.filter(([n, a]: [string, any[]]) => n === 'eq' && a[0] === 'status').pop()
    expect(updateEq[1]).toEqual(['status', 'pending'])
    const inIds = client._calls.find(([n, a]: [string, any[]]) => n === 'in' && a[0] === 'id')
    expect(inIds[1][1]).toEqual(['a', 'd', 'e'])
  })

  it('dose da madrugada de hoje com tolerância vencida → 0 e sem UPDATE (INV-1)', async () => {
    const queue = [
      { data: [{ id: 'b', user_id: U_SP, scheduled_for: '2026-12-06T03:30:00Z', tolerance_minutes: 60 }], error: null },
      { data: [{ user_id: U_SP, timezone: 'America/Sao_Paulo' }], error: null },
    ]
    const client = makeQueueClient(queue)
    const repo = createDoseInstanceRepository({ client })
    const missed = await repo.markMissedDueInstances({ now: NOW })
    expect(missed).toBe(0)
    expect(client._calls.some(([n]: [string]) => n === 'update')).toBe(false)
  })

  it('nenhuma candidata → 0, sem ler fusos nem UPDATE', async () => {
    const queue = [
      { data: [{ id: 'f', user_id: U_SP, scheduled_for: '2026-12-06T05:30:00Z', tolerance_minutes: 120 }], error: null },
    ]
    const client = makeQueueClient(queue)
    const repo = createDoseInstanceRepository({ client })
    const missed = await repo.markMissedDueInstances({ now: NOW })
    expect(missed).toBe(0)
    expect(client.from).toHaveBeenCalledTimes(1)
  })

  it('erro no SELECT propaga (throw)', async () => {
    const client = makeQueueClient([{ data: null, error: new Error('boom') }])
    const repo = createDoseInstanceRepository({ client })
    await expect(repo.markMissedDueInstances({ now: NOW })).rejects.toThrow('boom')
  })

  it('erro na leitura de fusos propaga sem UPDATE', async () => {
    const client = makeQueueClient([
      { data: [{ id: 'a', user_id: U_SP, scheduled_for: '2026-12-06T02:30:00Z', tolerance_minutes: 120 }], error: null },
      { data: null, error: new Error('tz boom') },
    ])
    const repo = createDoseInstanceRepository({ client })
    await expect(repo.markMissedDueInstances({ now: NOW })).rejects.toThrow('tz boom')
    expect(client._calls.some(([n]: [string]) => n === 'update')).toBe(false)
  })
})

describe('markTaken — re-anchor de missed (self-heal F2.5)', () => {
  it('aceita pending E missed (não só pending)', async () => {
    const queue = [{ data: [{ id: 'di-1' }], error: null }]
    const client = makeQueueClient(queue)
    const repo = createDoseInstanceRepository({ client })

    const ok = await repo.markTaken('di-1', 'log-9')
    expect(ok).toBe(true)
    const statusIn = client._calls.find(([n, a]: [string, any[]]) => n === 'in' && a[0] === 'status')
    expect(statusIn[1][1]).toEqual(['pending', 'missed', 'skipped_user'])
  })

  it('no-op (já taken) → false', async () => {
    const client = makeQueueClient([{ data: [], error: null }])
    const repo = createDoseInstanceRepository({ client })
    expect(await repo.markTaken('di-1', 'log-9')).toBe(false)
  })
})
