import { describe, it, expect } from 'vitest'
import {
  amrFromAccessToken,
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

describe('amrFromAccessToken', () => {
  const jwt = (payload: unknown) => {
    const b64 = Buffer.from(JSON.stringify(payload)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    return `h.${b64}.s`
  }

  it('lê amr como lista de objetos', () => {
    expect(amrFromAccessToken(jwt({ amr: [{ method: 'otp', timestamp: 1 }] }))).toEqual([{ method: 'otp', timestamp: 1 }])
  })

  it('atob do navegador exige globalThis como receiver', () => {
    const original = globalThis.atob
    globalThis.atob = function (this: unknown, data: string) {
      if (this !== globalThis) throw new TypeError('Illegal invocation')
      return original(data)
    } as typeof globalThis.atob
    try {
      expect(amrFromAccessToken(jwt({ amr: [{ method: 'otp', timestamp: 1 }] }))).toEqual([{ method: 'otp', timestamp: 1 }])
    } finally {
      globalThis.atob = original
    }
  })

  it('sem amr, token malformado ou não-string → null', () => {
    expect(amrFromAccessToken(jwt({ sub: 'x' }))).toBeNull()
    expect(amrFromAccessToken('sem-pontos')).toBeNull()
    expect(amrFromAccessToken('h.%%%.s')).toBeNull()
    expect(amrFromAccessToken(undefined)).toBeNull()
  })

  it('alimenta a regra: login com senha não é recuperação', () => {
    const amr = amrFromAccessToken(jwt({ amr: [{ method: 'password' }] }))
    expect(isRecoveryPending({ amr, marker: { user_id: 'u', ts: 1 }, userId: 'u' })).toBe(false)
  })
})
