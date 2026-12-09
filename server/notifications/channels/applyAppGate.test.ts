import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyAppGate } from './expoPushChannel.js'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

const devices = [
  { id: 'new', push_token: 'ExponentPushToken[a]', app_version: '0.36.0' },
  { id: 'old', push_token: 'ExponentPushToken[b]', app_version: '0.35.0' },
  { id: 'unknown', push_token: 'ExponentPushToken[c]', app_version: null },
]

const base = {
  title: 'T',
  body: 'rich',
  pushBody: 'novo',
  metadata: { kind: 'monthly_report', navigation: { screen: 'clinical-report', params: { days: 30 } } },
}

describe('applyAppGate', () => {
  it('sem gate: todos recebem o payload como veio', () => {
    expect(applyAppGate(devices, base).map((r) => r.payload)).toEqual([base, base, base])
  })

  it('legacy null (diário): só o app novo recebe; versão desconhecida conta como antiga', () => {
    const routed = applyAppGate(devices, { ...base, metadata: { ...base.metadata, appGate: { minAppVersion: '0.36.0', legacy: null } } })
    expect(routed.map((r) => r.device.id)).toEqual(['new'])
    expect(routed[0].payload.metadata).not.toHaveProperty('appGate')
  })

  it('legacy com destino e texto: app antigo recebe a variante, ordem preservada', () => {
    const routed = applyAppGate(devices, {
      ...base,
      metadata: {
        ...base.metadata,
        appGate: { minAppVersion: '0.36.0', legacy: { pushBody: 'antigo', navigation: { screen: 'history', params: {} } } },
      },
    })
    expect(routed.map((r) => r.device.id)).toEqual(['new', 'old', 'unknown'])
    expect(routed[0].payload.pushBody).toBe('novo')
    expect(routed[0].payload.metadata?.navigation).toEqual({ screen: 'clinical-report', params: { days: 30 } })
    expect(routed[1].payload.pushBody).toBe('antigo')
    expect(routed[1].payload.metadata?.navigation).toEqual({ screen: 'history', params: {} })
    expect(routed.every((r) => !('appGate' in (r.payload.metadata ?? {})))).toBe(true)
  })
})
