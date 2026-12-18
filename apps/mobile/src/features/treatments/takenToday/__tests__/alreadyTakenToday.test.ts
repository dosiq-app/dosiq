import { alreadyTakenToday } from '../alreadyTakenToday'

const mockGetWindow = jest.fn()
jest.mock('@dosiq/core', () => ({
  ...jest.requireActual('@dosiq/core'),
  createDoseInstanceRepository: () => ({ getWindow: (...a: unknown[]) => mockGetWindow(...a) }),
}))
jest.mock('@platform/supabase/nativeSupabaseClient', () => ({ supabase: {} }))

const P = { id: 'p1', user_id: 'u1' }

describe('alreadyTakenToday', () => {
  afterEach(() => { jest.clearAllMocks() })

  it('dose de hoje já tomada ⇒ true; só pendente ⇒ false', async () => {
    mockGetWindow.mockResolvedValueOnce([{ status: 'pending' }, { status: 'taken' }])
    expect(await alreadyTakenToday(P, 'America/Sao_Paulo')).toBe(true)
    mockGetWindow.mockResolvedValueOnce([{ status: 'pending' }])
    expect(await alreadyTakenToday(P, 'America/Sao_Paulo')).toBe(false)
    expect(mockGetWindow.mock.calls[0][0]).toBe('u1')
    expect(mockGetWindow.mock.calls[0][3]).toEqual({ protocolIds: ['p1'] })
  })

  it('sem id/dono ou falha de leitura ⇒ não pergunta', async () => {
    expect(await alreadyTakenToday({ id: 'p1' }, 'America/Sao_Paulo')).toBe(true)
    mockGetWindow.mockRejectedValueOnce(new Error('rede'))
    expect(await alreadyTakenToday(P, 'America/Sao_Paulo')).toBe(true)
  })
})
