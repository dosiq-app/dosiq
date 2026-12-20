import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { RECOVERY_MARKER_KEY, serializeRecoveryMarker } from '@dosiq/core'

const calls: string[] = []
const auth = {
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
  getSession: vi.fn(),
}

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth, from: vi.fn() }),
}))

let sb: typeof import('../supabase')

function jwtWithAmr(amr: unknown) {
  const payload = btoa(JSON.stringify({ amr })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `h.${payload}.s`
}

beforeAll(async () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://test.supabase.co')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon')
  sb = await import('../supabase')
})

beforeEach(() => {
  calls.length = 0
  window.localStorage.clear()
  auth.updateUser.mockImplementation(async () => {
    calls.push('update')
    return { data: {}, error: null }
  })
  auth.signInWithPassword.mockImplementation(async () => {
    calls.push('signIn')
    return { data: {}, error: null }
  })
  auth.signOut.mockImplementation(async (opts: { scope: string }) => {
    calls.push(`signOut:${opts?.scope}`)
    return { error: null }
  })
})

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

describe('completePasswordRecovery (PO-SEC-144-2, PO-144-3)', () => {
  it('ordem: troca → novo login com a senha nova → revoga as outras sessões; limpa o marcador', async () => {
    window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('u1', 1))
    await expect(sb.completePasswordRecovery('a@b.c', 'NovaSenha123')).resolves.toBe('done')
    expect(calls).toEqual(['update', 'signIn', 'signOut:others'])
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.c', password: 'NovaSenha123' })
    expect(window.localStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
  })

  it('erro da troca é lançado e nada mais roda; recuperação segue pendente', async () => {
    window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('u1', 1))
    auth.updateUser.mockResolvedValueOnce({ data: null, error: { code: 'weak_password' } })
    await expect(sb.completePasswordRecovery('a@b.c', 'x')).rejects.toEqual({ code: 'weak_password' })
    expect(auth.signInWithPassword).not.toHaveBeenCalled()
    expect(auth.signOut).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(RECOVERY_MARKER_KEY)).not.toBeNull()
  })

  it('falha do novo login encerra só a sessão local, nunca segue na sessão do link', async () => {
    auth.signInWithPassword.mockImplementationOnce(async () => {
      calls.push('signIn')
      return { data: null, error: { code: 'unexpected_failure' } }
    })
    await expect(sb.completePasswordRecovery('a@b.c', 'NovaSenha123')).resolves.toBe('relogin_required')
    expect(calls).toEqual(['update', 'signIn', 'signOut:local'])
  })

  it('erro ao revogar as outras sessões não desfaz a troca', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    auth.signOut.mockResolvedValueOnce({ error: { code: 'network' } })
    await expect(sb.completePasswordRecovery('a@b.c', 'NovaSenha123')).resolves.toBe('done')
    expect(JSON.stringify(spy.mock.calls)).not.toContain('NovaSenha123')
    spy.mockRestore()
  })
})

describe('cancelar e logout (PO-144-2, RC3 E-4)', () => {
  it('cancelar = signOut local + limpa o marcador', async () => {
    window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('u1', 1))
    await sb.cancelPasswordRecovery()
    expect(calls).toEqual(['signOut:local'])
    expect(window.localStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
  })

  it('logout normal segue global (comportamento anterior, agora explícito)', async () => {
    await sb.signOut()
    expect(calls).toEqual(['signOut:global'])
  })
})

describe('isPasswordRecoveryPending', () => {
  const session = (amr: unknown, id = 'u1') => ({ user: { id }, access_token: jwtWithAmr(amr) })

  it('amr recovery no JWT ⇒ pendente', () => {
    expect(sb.isPasswordRecoveryPending(session([{ method: 'recovery', timestamp: 1 }]))).toBe(true)
  })

  it('marcador de outro usuário é ignorado e removido', () => {
    window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('outro', 1))
    expect(sb.isPasswordRecoveryPending(session([{ method: 'otp' }]))).toBe(false)
    expect(window.localStorage.getItem(RECOVERY_MARKER_KEY)).toBeNull()
  })

  it('token ilegível cai no marcador', () => {
    window.localStorage.setItem(RECOVERY_MARKER_KEY, serializeRecoveryMarker('u1', 1))
    expect(sb.isPasswordRecoveryPending({ user: { id: 'u1' }, access_token: 'lixo' })).toBe(true)
  })

  it('sem sessão ⇒ não pendente', () => {
    expect(sb.isPasswordRecoveryPending(null)).toBe(false)
  })
})
