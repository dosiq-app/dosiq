import { describe, it, expect, afterEach, vi } from 'vitest'
import { decideHomeRedirect, isStandaloneDisplay } from '../redirect'

const loc = (search = '', hash = '') => ({ search, hash })
const ORIGIN = 'https://dosiq.app'

describe('decideHomeRedirect', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it.each([
    ['', ''],
    ['', '#'],
    ['?', ''],
    ['?utm_source=x', ''],
    ['', '#solucoes'],
    ['', '#funcionalidades'],
  ])('sem marcador (search=%j hash=%j) ⇒ fica na home', (search, hash) => {
    expect(decideHomeRedirect(loc(search, hash), false)).toBeNull()
  })

  it.each([
    ['', '#access_token=abc&refresh_token=def&type=recovery'],
    ['', '#access_token=abc&type=signup'],
    ['?code=pkce123', ''],
    ['?error_description=Link%20expirado&error_code=otp_expired', ''],
    ['?code=pkce123', '#foo'],
  ])('retorno de auth (search=%j hash=%j) ⇒ /app com o mesmo fragmento e query', (search, hash) => {
    expect(decideHomeRedirect(loc(search, hash), false)).toBe(`/app${search}${hash}`)
  })

  it.each(['?login=1', '?signup=1', '?auth=login', '?login', '?signup&utm_source=guia'])(
    'link antigo %s ⇒ /app preservando a query',
    (search) => {
      expect(decideHomeRedirect(loc(search), false)).toBe(`/app${search}`)
    },
  )

  it('PWA instalado (standalone) ⇒ /app', () => {
    expect(decideHomeRedirect(loc(), true)).toBe('/app')
  })

  // PO-SEC-143-2: o destino é constante; nenhuma entrada hostil tira o repasse da origem nem de /app
  it.each([
    ['', '#//evil.com'],
    ['', '#/\\evil.com'],
    ['?next=https://evil.com', ''],
    ['?redirect=//evil.com', ''],
    ['', '#%0d%0aLocation:%20https://evil.com'],
    ['?login=1&next=https://evil.com', '#//evil.com'],
    ['?code=x&redirect_to=https://evil.com', '#access_token=a'],
  ])('entrada hostil (search=%j hash=%j) não sai da origem nem de /app', (search, hash) => {
    for (const standalone of [false, true]) {
      const target = decideHomeRedirect(loc(search, hash), standalone)
      if (target === null) continue
      const url = new URL(target, ORIGIN)
      expect(url.origin).toBe(ORIGIN)
      expect(url.pathname).toBe('/app')
    }
  })
})

describe('isStandaloneDisplay', () => {
  it('matchMedia standalone ⇒ true', () => {
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: true }) as MediaQueryList, navigator: {} as Navigator })).toBe(true)
  })

  it('navigator.standalone (iOS) ⇒ true', () => {
    const nav = { standalone: true } as unknown as Navigator
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: false }) as MediaQueryList, navigator: nav })).toBe(true)
  })

  it('navegador comum ⇒ false; matchMedia que lança ⇒ false', () => {
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: false }) as MediaQueryList, navigator: {} as Navigator })).toBe(false)
    expect(
      isStandaloneDisplay({
        matchMedia: () => {
          throw new Error('x')
        },
        navigator: {} as Navigator,
      }),
    ).toBe(false)
  })
})
