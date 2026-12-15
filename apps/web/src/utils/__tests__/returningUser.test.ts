import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  RETURNING_USER_KEY,
  authCloseDestination,
  isReturningUser,
  logoutDestination,
  markReturningUser,
  resolveAuthDefaultLogin,
} from '../returningUser'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial }
  return {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => {
      data[k] = v
    },
  }
}

const throwing = {
  getItem: () => {
    throw new Error('bloqueado')
  },
  setItem: () => {
    throw new Error('bloqueado')
  },
}

function fakeWindow(standalone: boolean) {
  return {
    matchMedia: () => ({ matches: standalone }) as MediaQueryList,
    navigator: {} as Navigator,
  }
}

describe('returningUser', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it('marca e lê a volta do usuário', () => {
    const s = memoryStorage()
    expect(isReturningUser(s)).toBe(false)
    markReturningUser(s)
    expect(s.getItem(RETURNING_USER_KEY)).toBe('1')
    expect(isReturningUser(s)).toBe(true)
  })

  it('storage ausente ou bloqueado ⇒ visitante novo, sem lançar', () => {
    expect(() => markReturningUser(throwing)).not.toThrow()
    expect(isReturningUser(throwing)).toBe(false)
    expect(isReturningUser(undefined)).toBe(false)
  })

  it.each([
    ['', {}, false],
    ['', { [RETURNING_USER_KEY]: '1' }, true],
    ['?login=1', {}, true],
    ['?auth=login', {}, true],
    ['?signup=1', { [RETURNING_USER_KEY]: '1' }, false],
    ['?auth=signup', { [RETURNING_USER_KEY]: '1' }, false],
  ])('search %j com storage %j ⇒ login=%s', (search, stored, expected) => {
    expect(resolveAuthDefaultLogin(search, memoryStorage(stored))).toBe(expected)
  })

  it('logout: app instalado vai ao login em /app; navegador vai à home', () => {
    expect(logoutDestination(fakeWindow(true))).toBe('/app?login=1')
    expect(logoutDestination(fakeWindow(false))).toBe('/')
  })
})

describe('authCloseDestination', () => {
  const origin = 'https://dosiq.app'
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })
  it('volta ao guia de onde a pessoa veio', () => {
    expect(authCloseDestination('https://dosiq.app/guia/horario-8-em-8-horas?x=1#a', origin)).toBe('/guia/horario-8-em-8-horas?x=1#a')
  })
  it('home quando não há referrer, é outro domínio ou é o próprio app', () => {
    expect(authCloseDestination('', origin)).toBe('/')
    expect(authCloseDestination('https://google.com/search', origin)).toBe('/')
    expect(authCloseDestination('https://dosiq.app/app?signup=1', origin)).toBe('/')
    expect(authCloseDestination('https://dosiq.app/auth/callback', origin)).toBe('/')
  })
  it('não volta para caminho com barra dupla, que o navegador leria como outro domínio', () => {
    expect(authCloseDestination('https://dosiq.app//evil.com/x', origin)).toBe('/')
    expect(authCloseDestination('https://dosiq.app/\\\\evil.com', origin)).toBe('/')
  })
  it('não confunde caminho que só começa com "app"', () => {
    expect(authCloseDestination('https://dosiq.app/apple-guia', origin)).toBe('/apple-guia')
  })
})
