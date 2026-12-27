import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { fetchChatbotContextData } from '../fetchChatbotContextData'

/** Cada leitura falha ou trava sozinha; o resto do contexto segue. */

type Reply = { data?: unknown; error?: unknown; count?: number } | 'hang' | 'reject'

function clientWith(replies: Record<string, Reply>, filters: string[] = []) {
  return {
    from: (table: string) => {
      const run = () => {
        const reply = replies[table] ?? { data: [], error: null, count: 0 }
        if (reply === 'hang') return new Promise(() => {})
        if (reply === 'reject') return Promise.reject(Object.assign(new Error('Losartana de Ana'), { code: 'ECONN' }))
        return Promise.resolve(reply)
      }
      const chain: Record<string, unknown> = {}
      for (const m of ['select', 'is', 'gt', 'gte', 'lte', 'order', 'limit', 'range', 'in']) chain[m] = () => chain
      chain.eq = (column: string, value: unknown) => {
        if (column === 'user_id') filters.push(`${table}:${value}`)
        return chain
      }
      chain.maybeSingle = run
      chain.then = (ok: never, fail: never) => run().then(ok, fail)
      return chain
    },
  } as never
}
const load = (replies: Record<string, Reply>, over = {}) =>
  fetchChatbotContextData({ supabase: clientWith(replies), getUserId: async () => 'u1', timezone: 'America/Sao_Paulo', ...over })

let logged: ReturnType<typeof vi.spyOn>
beforeEach(() => { logged = vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.clearAllTimers()
})

describe('falha por bloco', () => {
  it.each([
    ['medicines', ['treatments', 'doses', 'steps', 'stock']],
    ['protocols', ['treatments', 'doses', 'steps', 'stock']],
    ['medicine_logs', ['doses']],
    ['titration_steps', ['steps']],
    ['biomarkers_log', ['measures']],
    ['dose_instances', ['doses', 'adherence']],
  ])('%s', async (table, blocks) => {
    const data = await load({ [table]: { data: null, error: { code: '42703', message: 'segredo' } } })
    expect([...data.unavailable].sort()).toEqual([...blocks].sort())
  })

  it('o log leva o nome da leitura e o código, nunca a mensagem', async () => {
    await load({ medicine_logs: 'reject' })
    expect(logged).toHaveBeenCalledWith('[chatbot] leitura falhou:', 'medicine_logs', 'ECONN')
    expect(JSON.stringify(logged.mock.calls)).not.toContain('Ana')
  })

  it('leitura travada desiste em 4 segundos', async () => {
    vi.useFakeTimers()
    const pending = load({ titration_steps: 'hang' })
    await vi.advanceTimersByTimeAsync(4000)
    expect((await pending).unavailable).toEqual(['steps'])
    expect(logged).toHaveBeenCalledWith('[chatbot] leitura falhou:', 'titration_steps', 'timeout')
  })

  it('tudo certo: nada indisponível', async () => {
    expect((await load({})).unavailable).toEqual([])
  })
})

describe('configurações', () => {
  it('sem fuso e sem conseguir lê-lo, não monta: hora errada é pior que hora ausente', async () => {
    await expect(load({ user_settings: 'reject' }, { timezone: undefined })).rejects.toThrow('fuso')
  })

  it('fuso nulo ou inválido cai em São Paulo; o já lido não consulta de novo', async () => {
    expect((await load({ user_settings: { data: { timezone: 'Marte/Base' }, error: null } }, { timezone: undefined })).timezone).toBe('America/Sao_Paulo')
    const data = await load({ user_settings: 'reject' }, { timezone: undefined, settings: { timezone: 'Asia/Tokyo', stock_tracking_enabled: false } })
    expect(data).toMatchObject({ timezone: 'Asia/Tokyo', stockTrackingEnabled: false })
    expect(logged).not.toHaveBeenCalled()
  })
})

it('toda consulta filtra pelo usuário', async () => {
  const filters: string[] = []
  await fetchChatbotContextData({ supabase: clientWith({}, filters), getUserId: async () => 'u1' })
  expect(filters).toHaveLength(13)
  expect(filters.every((f) => f.endsWith(':u1'))).toBe(true)
})
