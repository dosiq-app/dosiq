import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  categorizeError,
  decideDlqRetry,
  dlqSubjectKey,
  doseInstanceIdsOf,
  isRetryableKind,
  maskPushTokens,
  stripNullish,
} from './dlqPolicy.js'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

const NOW = new Date('2026-12-06T14:00:00.000Z') // 11:00 SP — horário do reenvio
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString()

describe('decideDlqRetry — lista de tipos (PO-SEC-138-2)', () => {
  it.each(['dlq_digest', 'consent_prune_notice', 'prune_admin_alert', 'reactivation_notice', 'tipo_inventado', ''])(
    '%s ⇒ discarded kind_not_retryable',
    (kind) => {
      expect(decideDlqRetry({ notification_type: kind, created_at: hoursAgo(1) }, NOW)).toEqual({
        action: 'discard',
        reason: 'kind_not_retryable',
      })
    },
  )
})

describe('decideDlqRetry — validade por tipo (PO-138-12)', () => {
  it.each([
    ['stock_alert', 19, 'dispatch'],
    ['stock_alert', 21, 'discard'],
    ['adherence_report', 19, 'dispatch'],
    ['adherence_report', 21, 'discard'],
    ['daily_digest', 21, 'discard'],
    ['weekly_adherence', 5 * 24, 'dispatch'],
    ['weekly_adherence', 7 * 24, 'discard'],
    ['monthly_report', 26 * 24, 'dispatch'],
    ['monthly_report', 28 * 24, 'discard'],
  ])('%s com %ih ⇒ %s', (kind, age, action) => {
    expect(decideDlqRetry({ notification_type: kind, created_at: hoursAgo(age) }, NOW).action).toBe(action)
  })

  it('created_at ilegível ⇒ vencido', () => {
    expect(decideDlqRetry({ notification_type: 'stock_alert', created_at: null }, NOW)).toEqual({ action: 'discard', reason: 'expired' })
  })

  it('lembrete: ocorrência pendente dentro da tolerância ⇒ dispatch', () => {
    const inst = { id: 'i1', status: 'pending', scheduled_for: hoursAgo(1), tolerance_minutes: 120 }
    expect(decideDlqRetry({ notification_type: 'dose_reminder', created_at: hoursAgo(1) }, NOW, [inst]).action).toBe('dispatch')
  })

  it('lembrete: além da tolerância, já registrada ou sem ocorrência ⇒ expired', () => {
    const late = { id: 'i1', status: 'pending', scheduled_for: hoursAgo(20), tolerance_minutes: 120 }
    const taken = { id: 'i2', status: 'taken', scheduled_for: hoursAgo(1), tolerance_minutes: 120 }
    for (const insts of [[late], [taken], []]) {
      expect(decideDlqRetry({ notification_type: 'dose_reminder_misc', created_at: hoursAgo(1) }, NOW, insts)).toEqual({
        action: 'discard',
        reason: 'expired',
      })
    }
  })

  it('lembrete por plano: basta uma ocorrência viva', () => {
    const late = { id: 'i1', status: 'pending', scheduled_for: hoursAgo(20), tolerance_minutes: 60 }
    const live = { id: 'i2', status: 'pending', scheduled_for: hoursAgo(0.5), tolerance_minutes: 60 }
    expect(decideDlqRetry({ notification_type: 'dose_reminder_by_plan', created_at: hoursAgo(1) }, NOW, [late, live]).action).toBe('dispatch')
  })
})

describe('isRetryableKind', () => {
  it('nulo não é reenviável', () => {
    expect(isRetryableKind(null)).toBe(false)
    expect(isRetryableKind('stock_alert')).toBe(true)
  })
})

describe('dlqSubjectKey / doseInstanceIdsOf', () => {
  it('prioriza tratamento, depois medicamento normalizado, depois ocorrências', () => {
    expect(dlqSubjectKey({ protocolId: 'p1', medicineName: 'X' })).toBe('protocol:p1')
    expect(dlqSubjectKey({ protocolId: null, medicineName: '  Losartana ' })).toBe('medicine:losartana')
    const a = dlqSubjectKey({ doses: [{ instanceId: 'b' }, { instanceId: 'a' }] })
    const b = dlqSubjectKey({ doseInstanceIds: ['a', 'b'] })
    expect(a).toMatch(/^doses:[0-9a-f]{32}$/)
    expect(a).toBe(b)
    expect(dlqSubjectKey({})).toBe('')
    expect(dlqSubjectKey(null)).toBe('')
  })

  it('ids: direto ou por dose, sem vazios nem repetidos', () => {
    expect(doseInstanceIdsOf({ doseInstanceIds: ['a', '', 'a', 3] })).toEqual(['a'])
    expect(doseInstanceIdsOf({ doses: [{ instanceId: 'x' }, null, {}] })).toEqual(['x'])
    expect(doseInstanceIdsOf(undefined)).toEqual([])
  })
})

describe('stripNullish', () => {
  it('remove null e undefined do topo, mantém falsy válidos', () => {
    expect(stripNullish({ protocolId: null, a: undefined, b: 0, c: '', d: false, e: 'x' })).toEqual({ b: 0, c: '', d: false, e: 'x' })
  })
})

describe('maskPushTokens (PO-SEC-138-4)', () => {
  it('mascara tokens Expo e APNs, preserva o resto', () => {
    const msg = '"ExponentPushToken[abcDEF123]" is not a registered push notification recipient'
    expect(maskPushTokens(msg)).toBe('"ExponentPushToken[***]" is not a registered push notification recipient')
    expect(maskPushTokens('ExpoPushToken[zz] falhou')).toBe('ExpoPushToken[***] falhou')
    expect(maskPushTokens(`apns ${'a1'.repeat(32)} BadDeviceToken`)).toBe('apns *** BadDeviceToken')
  })

  it('mensagem sem token intacta; nulo segue nulo', () => {
    expect(maskPushTokens('Expo 503 Service Unavailable')).toBe('Expo 503 Service Unavailable')
    expect(maskPushTokens(null)).toBeNull()
    expect(maskPushTokens(undefined)).toBeNull()
  })
})

describe('categorizeError', () => {
  it('mapeia Telegram, rede e desconhecido', () => {
    expect(categorizeError({ code: 403, message: 'bot was blocked by the user' })).toBe('invalid_chat')
    expect(categorizeError({ code: 429 })).toBe('rate_limit')
    expect(categorizeError({ code: 'DeviceNotRegistered', message: 'x' })).toBe('unknown')
    expect(categorizeError({ message: 'ETIMEDOUT' })).toBe('network_error')
    expect(categorizeError(null)).toBe('unknown')
  })
})
