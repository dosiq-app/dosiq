import { describe, it, expect, afterEach, vi } from 'vitest'
import { mapDeeplinkToWebPath } from './webPushChannel'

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
})
