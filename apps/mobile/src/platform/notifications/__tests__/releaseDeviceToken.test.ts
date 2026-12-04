// Spec 136 · ADR-134 — aparelho com sessão e sem permissão libera o próprio token (PO-136-4, PO-SEC-1).
const mockGetToken = jest.fn()
jest.mock('../getExpoPushToken', () => ({ getExpoPushToken: () => mockGetToken() }))
const mockStore = new Map<string, string>()
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => { mockStore.set(k, v) }),
  removeItem: jest.fn(async (k: string) => { mockStore.delete(k) }),
}))

import AsyncStorage from '@react-native-async-storage/async-storage'
import { awaitPendingRelease, clearReleaseFlag, hashToken, isTokenReleased, releaseDeviceToken } from '../releaseDeviceToken'
import { PUSH_TOKEN_KEY } from '../pushTokenKey'

const TOKEN = 'ExponentPushToken[abc123]'
const rpc = jest.fn()
const supabase = { rpc }

beforeEach(() => {
  mockStore.clear()
  mockGetToken.mockResolvedValue(TOKEN)
  rpc.mockResolvedValue({ data: null, error: null })
})

afterEach(() => {
  jest.clearAllMocks()
  jest.clearAllTimers()
})

describe('releaseDeviceToken', () => {
  it('libera o token expo pela RPC e grava a marca sem o token em claro', async () => {
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })
    expect(rpc).toHaveBeenCalledWith('release_notification_device', { p_provider: 'expo', p_push_token: TOKEN })
    expect(JSON.stringify([...mockStore.values()])).not.toContain(TOKEN)
    expect([...mockStore.values()]).toEqual([`u1:${hashToken(TOKEN)}`])
  })

  it('sem token ⇒ no-op', async () => {
    mockGetToken.mockResolvedValue(null)
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('sem userId ⇒ no-op', async () => {
    await releaseDeviceToken({ supabase, userId: null, provider: 'expo' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('marca igual ⇒ sem RPC; outra conta ⇒ RPC de novo', async () => {
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })
    expect(rpc).toHaveBeenCalledTimes(1)
    await releaseDeviceToken({ supabase, userId: 'u2', provider: 'expo' })
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('chamadas concorrentes compartilham uma RPC', async () => {
    await Promise.all([
      releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' }),
      releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' }),
    ])
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('clearReleaseFlag ⇒ próxima negação libera de novo', async () => {
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })
    await clearReleaseFlag('expo')
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('RPC com erro ⇒ não lança e não grava marca', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: `boom ${TOKEN}` } })
    await expect(releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })).resolves.toBeUndefined()
    expect(AsyncStorage.setItem).not.toHaveBeenCalled()
  })

  it('RPC rejeita ⇒ não lança', async () => {
    rpc.mockRejectedValue(new Error('Network request failed'))
    await expect(releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })).resolves.toBeUndefined()
  })

  it('LA usa o token passado, sem consultar o token expo', async () => {
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'apns_liveactivity', token: 'la-tok' })
    expect(mockGetToken).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith('release_notification_device', { p_provider: 'apns_liveactivity', p_push_token: 'la-tok' })
  })

  it('LA sem token conhecido ⇒ no-op', async () => {
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'apns_liveactivity', token: null })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('liberação expo apaga o token local (retry de foreground volta a registrar)', async () => {
    mockStore.set(PUSH_TOKEN_KEY, TOKEN)
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' })
    expect(mockStore.has(PUSH_TOKEN_KEY)).toBe(false)
  })

  it('isTokenReleased reflete a marca da conta', async () => {
    await releaseDeviceToken({ supabase, userId: 'u1', provider: 'apns_liveactivity', token: 'la' })
    expect(await isTokenReleased('apns_liveactivity', 'u1', 'la')).toBe(true)
    expect(await isTokenReleased('apns_liveactivity', 'u2', 'la')).toBe(false)
  })

  it('contas diferentes em voo não compartilham a execução', async () => {
    await Promise.all([
      releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' }),
      releaseDeviceToken({ supabase, userId: 'u2', provider: 'expo' }),
    ])
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('awaitPendingRelease espera a liberação em voo terminar', async () => {
    let resolveRpc: (v: unknown) => void = () => {}
    rpc.mockReturnValue(new Promise((r) => { resolveRpc = r }))
    const order: string[] = []
    const rel = releaseDeviceToken({ supabase, userId: 'u1', provider: 'expo' }).then(() => order.push('release'))
    const reg = awaitPendingRelease('expo').then(() => order.push('register'))
    await Promise.resolve()
    resolveRpc({ data: null, error: null })
    await Promise.all([rel, reg])
    expect(order).toEqual(['release', 'register'])
  })
})
