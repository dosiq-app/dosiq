import { describe, it, expect } from 'vitest'
import { normalizeAppPath, APP_BASE_PATH } from '../appPath'

describe('normalizeAppPath', () => {
  it.each([
    ['/app', '/'],
    ['/app/', '/'],
    ['/app/today', '/today'],
    ['/app/today/', '/today'],
    ['/app//stock', '/stock'],
    ['/app/admin-dlq', '/admin-dlq'],
    ['/app/health-history', '/health-history'],
    ['/application', '/application'],
    ['/apple', '/apple'],
    ['/', '/'],
    ['', '/'],
    ['/today', '/today'],
    ['/auth/callback', '/auth/callback'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeAppPath(input)).toBe(expected)
  })

  it('base do SPA é /app', () => {
    expect(APP_BASE_PATH).toBe('/app')
  })
})
