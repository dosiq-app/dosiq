import { describe, it, expect } from 'vitest'
import {
  isRecoveryPending,
  parseRecoveryMarker,
  serializeRecoveryMarker,
  RECOVERY_MARKER_KEY,
} from '../passwordRecovery'

const USER = 'u-1'
const OTHER = 'u-2'
const marker = (userId: string) => ({ user_id: userId, ts: 1 })

describe('isRecoveryPending', () => {
  it.each([
    ['amr recovery (objeto), sem marcador', [{ method: 'recovery', timestamp: 1 }], null, true],
    ['amr recovery (string), sem marcador', ['recovery'], null, true],
    ['amr recovery com marcador de outro usuário', ['recovery'], marker(OTHER), true],
    ['amr password vence marcador do mesmo usuário', [{ method: 'password' }], marker(USER), false],
    ['amr otp + marcador do mesmo usuário', [{ method: 'otp' }], marker(USER), true],
    ['amr otp + marcador de outro usuário', [{ method: 'otp' }], marker(OTHER), false],
    ['amr vazio + marcador do mesmo usuário', [], marker(USER), true],
    ['amr null + marcador do mesmo usuário', null, marker(USER), true],
    ['amr undefined sem marcador', undefined, null, false],
    ['amr password sem marcador', ['password'], null, false],
    ['entrada malformada no amr é ignorada', [{ method: 42 }, null as unknown as string], marker(USER), true],
  ])('%s', (_label, amr, m, expected) => {
    expect(isRecoveryPending({ amr: amr as never, marker: m, userId: USER })).toBe(expected)
  })

  it('sem usuário nunca é pendente', () => {
    expect(isRecoveryPending({ amr: ['recovery'], marker: marker(USER), userId: null })).toBe(false)
    expect(isRecoveryPending({ amr: ['recovery'], marker: null, userId: '' })).toBe(false)
  })
})

describe('marcador', () => {
  it('serializa só user_id e ts (sem token, e-mail ou senha)', () => {
    const raw = serializeRecoveryMarker(USER, 123)
    expect(JSON.parse(raw)).toEqual({ user_id: USER, ts: 123 })
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['ts', 'user_id'])
  })

  it('ida e volta', () => {
    expect(parseRecoveryMarker(serializeRecoveryMarker(USER, 5))).toEqual({ user_id: USER, ts: 5 })
  })

  it.each([
    ['null', null],
    ['vazio', ''],
    ['JSON inválido', '{nope'],
    ['legado "true"', 'true'],
    ['sem user_id', '{"ts":1}'],
    ['user_id vazio', '{"user_id":"","ts":1}'],
    ['ts não numérico', '{"user_id":"u","ts":"1"}'],
    ['array', '[1]'],
  ])('parse devolve null para %s', (_label, raw) => {
    expect(parseRecoveryMarker(raw)).toBeNull()
  })

  it('chave nova, diferente da flag antiga', () => {
    expect(RECOVERY_MARKER_KEY).toBe('@dosiq/recovery-pending')
  })
})
