import { describe, it, expect, afterEach, vi } from 'vitest'
import { mapDeeplinkToWebPath } from './webPushChannel.js'

describe('mapDeeplinkToWebPath', () => {
  afterEach(() => {
    vi.clearAllMocks()
    vi.clearAllTimers()
  })

  it.each([
    [null, '/app'],
    [undefined, '/app'],
    ['', '/app'],
    ['dosiq://', '/app'],
    ['dosiq://today', '/app/today'],
    ['dosiq://today?protocolId=abc', '/app/today?protocolId=abc'],
    ['dosiq://stock', '/app/stock'],
    ['dosiq://admin/dlq', '/app/admin-dlq'],
  ])('%s → %s', (input, expected) => {
    expect(mapDeeplinkToWebPath(input)).toBe(expected)
  })
  it.each([
    ['today', '/app/today'],
    ['/app', '/app'],
    ['/app/today', '/app/today'],
    ['/app?x=1', '/app?x=1'],
  ])('%s fora do formato dosiq:// não gera rota inválida nem prefixo duplo', (input, expected) => {
    expect(mapDeeplinkToWebPath(input)).toBe(expected)
  })
})
