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

import AsyncStorage from '@react-native-async-storage/async-storage'
import { RECOVERY_MARKER_KEY, serializeRecoveryMarker } from '@dosiq/core'
import {
  clearRecovery,
  isRecoveryActive,
  markRecovery,
  resolveRecoveryOnBoot,
  setRecoveryActive,
} from '../recoveryGate'

const jwt = (payload: unknown) =>
  `h.${Buffer.from(JSON.stringify(payload)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.s`

describe('recoveryGate', () => {
  afterEach(async () => {
    setRecoveryActive(false)
    await AsyncStorage.clear()
  })

  it('reabrir o app com a sessão do link (amr otp + marcador) continua na recuperação', async () => {
    await AsyncStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('u-1', 1))
    const pending = await resolveRecoveryOnBoot({ access_token: jwt({ amr: [{ method: 'otp' }] }), user: { id: 'u-1' } })
    expect(pending).toBe(true)
  })

  it('login com senha vence marcador antigo', async () => {
    await AsyncStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('u-1', 1))
    const pending = await resolveRecoveryOnBoot({ access_token: jwt({ amr: [{ method: 'password' }] }), user: { id: 'u-1' } })
    expect(pending).toBe(false)
  })

  it('marcador de outra pessoa é ignorado e removido', async () => {
    await AsyncStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('u-2', 1))
    const pending = await resolveRecoveryOnBoot({ access_token: jwt({ amr: [{ method: 'otp' }] }), user: { id: 'u-1' } })
    expect(pending).toBe(false)
    expect(await AsyncStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
  })

  it('sem sessão nunca é recuperação', async () => {
    expect(await resolveRecoveryOnBoot(null)).toBe(false)
  })

  it('marcador guarda só user_id e horário; clear apaga marcador e a flag antiga', async () => {
    await AsyncStorage.setItem('@dosiq/recovery-flow', 'true')
    await markRecovery('u-1')
    expect(isRecoveryActive()).toBe(true)
    expect(Object.keys(JSON.parse((await AsyncStorage.getItem(RECOVERY_MARKER_KEY)) as string)).sort()).toEqual(['ts', 'user_id'])
    await clearRecovery()
    expect(isRecoveryActive()).toBe(false)
    expect(await AsyncStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
    expect(await AsyncStorage.getItem('@dosiq/recovery-flow')).toBeNull()
  })

  it('storage quebrado não derruba: recuperação segue em memória', async () => {
    const spy = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('cheio'))
    await markRecovery('u-1')
    expect(isRecoveryActive()).toBe(true)
    spy.mockRestore()
  })
})
