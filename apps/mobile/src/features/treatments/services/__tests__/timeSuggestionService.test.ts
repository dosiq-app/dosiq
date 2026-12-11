// timeSuggestionService.test.ts — par agendado → proposto lido do último insight de horário
// Framework: Jest (jest-expo) — rodar em apps/mobile/

const mockChain: any = {}
for (const m of ['from', 'select', 'eq', 'gte', 'order']) mockChain[m] = jest.fn(() => mockChain)
mockChain.limit = jest.fn()
jest.mock('../../../../platform/supabase/nativeSupabaseClient', () => ({
  get supabase() { return mockChain },
}))

import { fetchLatestTimeSuggestion, pairFromLogRow } from '../timeSuggestionService'

const row = (params: Record<string, unknown>) => ({ provider_metadata: { navigation: { params } } })

describe('pairFromLogRow', () => {
  afterEach(() => { jest.clearAllMocks() })

  it('extrai o par do destino gravado', () => {
    expect(pairFromLogRow(row({ scheduleTime: '08:00', proposedTime: '08:45' }))).toEqual({ from: '08:00', to: '08:45' })
  })

  it('descarta destino sem par válido (aviso de lacunas, formato errado, par igual)', () => {
    expect(pairFromLogRow(row({ protocolId: 'p1' }))).toBeNull()
    expect(pairFromLogRow(row({ scheduleTime: '8:00', proposedTime: '08:45' }))).toBeNull()
    expect(pairFromLogRow(row({ scheduleTime: '08:00', proposedTime: '08:00' }))).toBeNull()
    expect(pairFromLogRow(null)).toBeNull()
  })
})

describe('fetchLatestTimeSuggestion', () => {
  afterEach(() => { jest.clearAllMocks() })

  it('pega o insight de horário mais recente, pulando o semanal de lacunas', async () => {
    mockChain.limit.mockResolvedValue({
      data: [row({ protocolId: 'p1' }), row({ scheduleTime: '20:00', proposedTime: '21:45' })],
      error: null,
    })
    await expect(fetchLatestTimeSuggestion('p1')).resolves.toEqual({ from: '20:00', to: '21:45' })
    expect(mockChain.from).toHaveBeenCalledWith('notification_log')
    expect(mockChain.eq).toHaveBeenCalledWith('protocol_id', 'p1')
    expect(mockChain.eq).toHaveBeenCalledWith('notification_type', 'weekly_adherence')
  })

  it('erro de leitura ⇒ sem sugestão', async () => {
    mockChain.limit.mockResolvedValue({ data: null, error: { message: 'x' } })
    await expect(fetchLatestTimeSuggestion('p1')).resolves.toBeNull()
  })
})
