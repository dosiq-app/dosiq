// Janelas da consulta do contexto do chatbot: meia-noite do dia da AGENDA, no fuso informado —
// nunca no fuso do runtime (servidor em UTC, aparelho em outro país).

import { describe, it, expect, afterEach, vi } from 'vitest'

const windowCalls: Array<[string, unknown, unknown]> = []
vi.mock('../../repositories/createDoseInstanceRepository', () => ({
  createDoseInstanceRepository: () => ({
    getWindow: async (userId: string, from: unknown, to: unknown) => {
      windowCalls.push([userId, from, to])
      return []
    },
    countByStatus: async () => ({ taken: 0, missed: 0 }),
  }),
}))

import { fetchChatbotContextData } from '../fetchChatbotContextData'

function fakeSupabase(gteCalls: Array<[string, unknown]>) {
  const result = { data: [], error: null }
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'is', 'order', 'limit', 'lt', 'lte', 'in', 'gt']) chain[m] = () => chain
  chain.gte = (col: string, val: unknown) => {
    gteCalls.push([col, val])
    return chain
  }
  chain.maybeSingle = async () => ({ data: null, error: null })
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res)
  return { from: () => chain } as never
}

describe('fetchChatbotContextData — janelas no fuso da agenda', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    windowCalls.length = 0
  })

  it('Tóquio: os registros de hoje e a janela de doses começam à meia-noite de Tóquio', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-10T15:00:00Z'), toFake: ['Date'] }) // 00:00 de 11/12 em Tóquio
    const gteCalls: Array<[string, unknown]> = []

    await fetchChatbotContextData({
      supabase: fakeSupabase(gteCalls),
      getUserId: async () => 'u1',
      timezone: 'Asia/Tokyo',
    })

    expect(gteCalls).toContainEqual(['taken_at', '2026-12-10T15:00:00.000Z']) // 00:00 de 11/12 JST
    const [, from, to] = windowCalls[0]
    expect(from).toBe(getIso('2026-12-11', -2))
    expect(to).toBe(getIso('2026-12-11', 2))
  })
})

// Meia-noite de (dia + delta) em Tóquio (UTC+9, sem horário de verão).
function getIso(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + delta) - 9 * 3600 * 1000).toISOString()
}
