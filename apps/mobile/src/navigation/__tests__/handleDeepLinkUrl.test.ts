import { jest } from '@jest/globals'

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>()
  return {
    getItem: jest.fn(async (k: string) => store.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => { store.set(k, v) }),
    removeItem: jest.fn(async (k: string) => { store.delete(k) }),
    multiRemove: jest.fn(async (keys: string[]) => { keys.forEach((k) => store.delete(k)) }),
    clear: jest.fn(async () => { store.clear() }),
  }
})

jest.mock('../../platform/supabase/nativeSupabaseClient', () => ({
  supabase: {
    auth: {
      setSession: jest.fn(),
      exchangeCodeForSession: jest.fn(),
    },
  },
}))

import AsyncStorage from '@react-native-async-storage/async-storage'
import { RECOVERY_MARKER_KEY, parseRecoveryMarker } from '@dosiq/core'
import { supabase } from '../../platform/supabase/nativeSupabaseClient'
import { handleDeepLinkUrl } from '../handleDeepLinkUrl'
import { isRecoveryActive, setRecoveryActive } from '../../platform/auth/recoveryGate'

const auth = supabase.auth as jest.Mocked<typeof supabase.auth>
const session = { user: { id: 'u-1' } }
const recoveryHash = '#access_token=AT&expires_in=3600&refresh_token=RT&token_type=bearer&type=recovery'

describe('handleDeepLinkUrl', () => {
  afterEach(async () => {
    jest.clearAllMocks()
    setRecoveryActive(false)
    await AsyncStorage.clear()
  })

  it.each(['dosiq://auth/callback', 'https://dosiq.app/auth/callback'])(
    'recuperação por %s liga o gate ANTES do setSession e grava o marcador do usuário',
    async (base) => {
      let activeDuringSetSession: boolean | null = null
      auth.setSession.mockImplementation(async () => {
        activeDuringSetSession = isRecoveryActive()
        return { data: { session, user: session.user }, error: null } as never
      })
      await handleDeepLinkUrl(`${base}${recoveryHash}`)
      expect(activeDuringSetSession).toBe(true)
      expect(auth.setSession).toHaveBeenCalledWith({ access_token: 'AT', refresh_token: 'RT' })
      expect(isRecoveryActive()).toBe(true)
      const marker = parseRecoveryMarker(await AsyncStorage.getItem(RECOVERY_MARKER_KEY))
      expect(marker?.user_id).toBe('u-1')
    },
  )

  it('setSession falha: desliga o gate e não deixa marcador', async () => {
    auth.setSession.mockResolvedValue({ data: { session: null, user: null }, error: { message: 'x' } } as never)
    await handleDeepLinkUrl(`dosiq://auth/callback${recoveryHash}`)
    expect(isRecoveryActive()).toBe(false)
    expect(await AsyncStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
  })

  it('setSession lança: desliga o gate', async () => {
    auth.setSession.mockRejectedValue(new Error('rede'))
    await handleDeepLinkUrl(`dosiq://auth/callback${recoveryHash}`)
    expect(isRecoveryActive()).toBe(false)
  })

  it('cadastro abre a sessão sem ligar a recuperação', async () => {
    auth.setSession.mockResolvedValue({ data: { session, user: session.user }, error: null } as never)
    await handleDeepLinkUrl('dosiq://auth/callback#access_token=AT&refresh_token=RT&type=signup')
    expect(auth.setSession).toHaveBeenCalled()
    expect(isRecoveryActive()).toBe(false)
  })

  it('link expirado ou já usado avisa, sem abrir sessão', async () => {
    const onLinkError = jest.fn()
    await handleDeepLinkUrl(
      'dosiq://auth/callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid',
      { onLinkError },
    )
    expect(onLinkError).toHaveBeenCalledWith('otp_expired')
    expect(auth.setSession).not.toHaveBeenCalled()
    expect(isRecoveryActive()).toBe(false)
  })

  it.each([
    '',
    'dosiq://auth/callback',
    'dosiq://auth/callback#type=recovery&access_token=AT',
    'dosiq://dose/123#access_token=AT&refresh_token=RT&type=recovery',
  ])('sem sessão reconhecível é no-op: %s', async (url) => {
    await handleDeepLinkUrl(url)
    expect(auth.setSession).not.toHaveBeenCalled()
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled()
    expect(isRecoveryActive()).toBe(false)
  })

  it('PKCE de recuperação: troca o code e marca o usuário', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session, user: session.user }, error: null } as never)
    await handleDeepLinkUrl('https://dosiq.app/auth/callback?code=C1&type=recovery')
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('C1')
    expect(isRecoveryActive()).toBe(true)
    const marker = parseRecoveryMarker(await AsyncStorage.getItem(RECOVERY_MARKER_KEY))
    expect(marker?.user_id).toBe(session.user.id)
  })

  it('PKCE de recuperação com erro devolvido: gate desligado e sem marcador', async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error: { message: 'x' } } as never)
    await handleDeepLinkUrl('https://dosiq.app/auth/callback?code=C1&type=recovery')
    expect(isRecoveryActive()).toBe(false)
    expect(await AsyncStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
  })

  it('link velho com a recuperação já em andamento não desliga o gate nem apaga o marcador', async () => {
    setRecoveryActive(true)
    await AsyncStorage.setItem(RECOVERY_MARKER_KEY, JSON.stringify({ user_id: 'u-1', ts: 1 }))
    auth.exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error: { message: 'x' } } as never)
    await handleDeepLinkUrl('https://dosiq.app/auth/callback?code=C1&type=recovery')
    expect(isRecoveryActive()).toBe(true)
    expect(await AsyncStorage.getItem(RECOVERY_MARKER_KEY)).not.toBeNull()
    auth.setSession.mockRejectedValue(new Error('net'))
    await handleDeepLinkUrl('dosiq://auth/callback#access_token=AT&refresh_token=RT&type=recovery')
    expect(isRecoveryActive()).toBe(true)
  })

  it('PKCE de recuperação com exceção: gate desligado e sem marcador', async () => {
    auth.exchangeCodeForSession.mockRejectedValue(new Error('net'))
    await handleDeepLinkUrl('https://dosiq.app/auth/callback?code=C1&type=recovery')
    expect(isRecoveryActive()).toBe(false)
    expect(await AsyncStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
  })
})
