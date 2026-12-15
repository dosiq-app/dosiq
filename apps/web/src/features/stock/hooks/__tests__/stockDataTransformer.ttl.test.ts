import { describe, it, expect, afterEach, vi } from 'vitest'

// Navegador fora de São Paulo: o relógio de parede de SP lido como instante fica deslocado em
// horas. A validade pós-abertura compara instantes reais e não pode depender dele.
vi.mock('@utils/dateUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@utils/dateUtils')>()
  return { ...actual, getNow: () => new Date(Date.now() - 3 * 60 * 60 * 1000) }
})

import { transformStockItems } from '../_stockDataTransformer'

describe('_stockDataTransformer — validade pós-abertura em instantes reais', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  const med = { id: 'm1', name: 'Insulina', dosage_unit: 'ui/ml', presentation: 'injetavel', shelf_life_days: 7 }
  const run = (entries) =>
    transformStockItems([med], [], { m1: { total: 2, entries } }, {}, () => 'normal', () => 50)[0]

  it('lote vencido há 2h aparece vencido, mesmo com relógio de parede deslocado', () => {
    vi.useFakeTimers({ now: new Date('2026-12-10T12:00:00Z'), toFake: ['Date'] })

    const item = run([{ quantity: 2, opened_at: '2026-12-03T10:00:00Z' }])

    expect(item.ttlAlert?.type).toBe('expired')
  })
})
