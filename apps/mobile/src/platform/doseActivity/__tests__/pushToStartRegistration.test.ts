// Spec 091 — PO-4/INV-3 (registro só com conta confirmada no servidor) e PO-SEC-1 (token guardado
// para a saída desativar a linha `apns_liveactivity`).
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from '@platform/supabase/nativeSupabaseClient'
import { syncNotificationDevice } from '@platform/notifications/syncNotificationDevice'
import { getPushToStartToken } from '../liveActivityService'
import { registerPushToStart, resetPushToStartDedupe } from '../pushToStartRegistration'
import { LIVE_ACTIVITY_PUSH_TOKEN_KEY } from '@platform/session/localDataWipe'

jest.mock('@platform/supabase/nativeSupabaseClient', () => ({ supabase: { auth: { getUser: jest.fn() } } }))
jest.mock('@platform/notifications/syncNotificationDevice', () => ({ syncNotificationDevice: jest.fn(() => Promise.resolve()) }))
jest.mock('../liveActivityService', () => ({ getPushToStartToken: jest.fn() }))

const getUser = supabase.auth.getUser as unknown as jest.Mock
const USER = '11111111-1111-4111-8111-111111111111'
const TOKEN = 'e4ff37a4'

beforeEach(() => {
  resetPushToStartDedupe()
  jest.mocked(getPushToStartToken).mockResolvedValue(TOKEN)
  getUser.mockResolvedValue({ data: { user: { id: USER } }, error: null })
})

afterEach(() => {
  jest.clearAllMocks()
  jest.clearAllTimers()
})

it('conta confirmada ⇒ registra apns_liveactivity e guarda o token para a saída', async () => {
  await registerPushToStart(USER)
  expect(syncNotificationDevice).toHaveBeenCalledWith(expect.objectContaining({ userId: USER, token: TOKEN, provider: 'apns_liveactivity' }))
  expect(AsyncStorage.setItem).toHaveBeenCalledWith(LIVE_ACTIVITY_PUSH_TOKEN_KEY, TOKEN)
})

it('conta excluída (getUser 403) ⇒ não registra', async () => {
  getUser.mockResolvedValue({ data: { user: null }, error: Object.assign(new Error('x'), { status: 403, code: 'user_not_found' }) })
  await registerPushToStart(USER)
  expect(syncNotificationDevice).not.toHaveBeenCalled()
})

it('sem rede na confirmação ⇒ não registra (nunca escreve no escuro)', async () => {
  getUser.mockRejectedValue(new Error('Network request failed'))
  await registerPushToStart(USER)
  expect(syncNotificationDevice).not.toHaveBeenCalled()
})

it('dedupe: mesmo par não re-registra; depois do reset do logout, a mesma pessoa re-registra', async () => {
  await registerPushToStart(USER)
  await registerPushToStart(USER)
  expect(syncNotificationDevice).toHaveBeenCalledTimes(1)
  resetPushToStartDedupe()
  await registerPushToStart(USER)
  expect(syncNotificationDevice).toHaveBeenCalledTimes(2)
})

describe('spec 136 · ADR-134 — LA desligada libera o último token conhecido', () => {
  it('SO sem token + token salvo ⇒ RPC de liberação com o token salvo', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: null })
    ;(supabase as any).rpc = rpc
    jest.mocked(getPushToStartToken).mockResolvedValue(null as any)
    jest.mocked(AsyncStorage.getItem).mockImplementation(async (k: string) => (k === LIVE_ACTIVITY_PUSH_TOKEN_KEY ? 'la-old' : null))
    await registerPushToStart(USER)
    expect(rpc).toHaveBeenCalledWith('release_notification_device', { p_provider: 'apns_liveactivity', p_push_token: 'la-old' })
    expect(syncNotificationDevice).not.toHaveBeenCalled()
  })

  it('SO sem token e nada salvo ⇒ sem RPC', async () => {
    const rpc = jest.fn()
    ;(supabase as any).rpc = rpc
    jest.mocked(getPushToStartToken).mockResolvedValue(null as any)
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(null)
    await registerPushToStart(USER)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('registrar → LA desligada (libera) → religar com o MESMO token ⇒ registra de novo', async () => {
    const store = new Map<string, string>()
    jest.mocked(AsyncStorage.getItem).mockImplementation(async (k: string) => store.get(k) ?? null)
    jest.mocked(AsyncStorage.setItem).mockImplementation(async (k: string, v: string) => { store.set(k, v) })
    ;(supabase as any).rpc = jest.fn().mockResolvedValue({ data: null, error: null })
    await registerPushToStart(USER)
    jest.mocked(getPushToStartToken).mockResolvedValueOnce(null as any)
    await registerPushToStart(USER)
    await registerPushToStart(USER)
    expect(syncNotificationDevice).toHaveBeenCalledTimes(2)
  })

  it('já liberado nesta conta ⇒ sem getUser nem RPC', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: null })
    ;(supabase as any).rpc = rpc
    const store = new Map<string, string>([[LIVE_ACTIVITY_PUSH_TOKEN_KEY, 'la-old']])
    jest.mocked(AsyncStorage.getItem).mockImplementation(async (k: string) => store.get(k) ?? null)
    jest.mocked(AsyncStorage.setItem).mockImplementation(async (k: string, v: string) => { store.set(k, v) })
    jest.mocked(getPushToStartToken).mockResolvedValue(null as any)
    await registerPushToStart(USER)
    getUser.mockClear()
    await registerPushToStart(USER)
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(getUser).not.toHaveBeenCalled()
  })
})
