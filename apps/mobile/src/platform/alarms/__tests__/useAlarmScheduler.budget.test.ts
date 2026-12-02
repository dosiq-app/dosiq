// Orçamento de alarmes críticos (spec 134 B · PO-134-4/-6): não diários primeiro, teto por plataforma,
// prova `alarm_scheduled` só do que foi armado.

import { syncAlarms } from '../useAlarmScheduler'

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>()
  return {
    getItem: jest.fn(async (k) => store.get(k) ?? null),
    setItem: jest.fn(async (k, v) => { store.set(k, v) }),
    removeItem: jest.fn(async (k) => { store.delete(k) }),
    __store: store,
  }
})
jest.mock('@platform/supabase/nativeSupabaseClient', () => ({ supabase: {} }))
jest.mock('@platform/device/capabilityBulletin', () => ({
  readCapability: jest.fn(async () => null),
  emitCapability: jest.fn(async () => undefined),
  CAPABILITY_AUDIT_KEY: 'k',
  CAPABILITY_REFRESH_MS: 1,
}))
jest.mock('../snoozeAnchorStore', () => ({
  getSnoozeAnchors: jest.fn(async () => ({})),
  getSnoozeAttempts: jest.fn(async () => ({})),
  mergeSnoozeAnchors: (items) => items,
}))
jest.mock('../alarmService', () => ({
  alarmService: {
    cancelAll: jest.fn().mockResolvedValue(undefined),
    scheduleAlarm: jest.fn().mockResolvedValue(undefined),
    migrateLegacyAlarmChannels: jest.fn().mockResolvedValue(undefined),
  },
}))

const NOW = new Date('2026-12-01T12:00:00.000Z')
const DAY = 86400000
const mockEmit = jest.fn()
const mockGetWindow = jest.fn()
const mockEnsure = jest.fn()
let mockItems: any[] = []
jest.mock('@dosiq/core', () => ({
  createDoseInstanceRepository: () => ({ getWindow: mockGetWindow }),
  createCriticalAuditService: () => ({ emit: mockEmit }),
  buildDoseItemsFromInstances: () => mockItems,
  ensureInstancesUpTo: (...a) => mockEnsure(...a),
  getRawNow: () => new Date('2026-12-01T12:00:00.000Z'),
  addDays: (d, n) => new Date(d.getTime() + n * 86400000),
  parseISO: (s) => new Date(s),
  ...jest.requireActual('@dosiq/core/services/alarmBudget'),
  INTERVAL_DAYS_MAX: 180,
}))

const { alarmService } = require('../alarmService')
const RN = require('react-native')
const ORIGINAL_OS = RN.Platform.OS

const item = (instanceId: string, offsetMs: number, protocolId: string) => ({
  instanceId,
  protocolId,
  scheduledFor: new Date(NOW.getTime() + offsetMs).toISOString(),
  status: 'pending',
  critical: true,
  toleranceMinutes: 120,
  medicineName: 'X',
})
const daily = (pid: string, days: number, minuteOffset = 0) =>
  Array.from({ length: days * 3 }, (_, i) =>
    item(`${pid}-${i}`, 3600000 + Math.floor(i / 3) * DAY + (i % 3) * 8 * 3600000 + minuteOffset * 60000, pid))

const protocols = [
  { id: 'd', frequency: 'diário', active: true },
  { id: 'w', frequency: 'semanal', active: true },
  { id: 'm', frequency: 'intervalo_dias', active: true },
]
const sync = (p: any[] = protocols) => syncAlarms({ userId: 'u1', protocols: p, tz: 'America/Sao_Paulo' })
const scheduledIds = () => alarmService.scheduleAlarm.mock.calls.map((c) => c[0].doseInstanceId)
const provedIds = () => mockEmit.mock.calls.map((c) => c[0]).filter((e) => e.event === 'alarm_scheduled').map((e) => e.doseInstanceId)

beforeEach(() => {
  RN.Platform.OS = 'android'
  mockEmit.mockResolvedValue({ ok: true })
  mockGetWindow.mockResolvedValue([])
  mockEnsure.mockResolvedValue(0)
})

afterEach(() => {
  RN.Platform.OS = ORIGINAL_OS
  require('@react-native-async-storage/async-storage').__store.clear()
  jest.clearAllMocks()
  jest.clearAllTimers()
})

describe('syncAlarms — orçamento (spec 134 B)', () => {
  it('semanal a 7 d e a cada 30 d a 30 d ficam armados e emitem alarm_scheduled (PO-134-4)', async () => {
    mockItems = [item('w1', 7 * DAY, 'w'), item('m1', 30 * DAY, 'm')]
    await sync()
    expect(scheduledIds()).toEqual(expect.arrayContaining(['w1', 'm1']))
    expect(provedIds().sort()).toEqual(['m1', 'w1'])
  })

  it('lê até 30 d para todos e, longe, só os não diários; gera só o gap curto', async () => {
    mockItems = []
    await sync()
    expect(mockGetWindow).toHaveBeenCalledTimes(2)
    const [, from1, to1, opts1] = mockGetWindow.mock.calls[0]
    expect(to1.getTime() - NOW.getTime()).toBe(30 * DAY)
    expect(NOW.getTime() - from1.getTime()).toBe(DAY)
    expect(opts1).toBeUndefined()
    const [, from2, to2, opts2] = mockGetWindow.mock.calls[1]
    expect(from2.getTime()).toBe(to1.getTime())
    expect(to2.getTime() - NOW.getTime()).toBe(3 * 180 * DAY)
    expect(opts2).toEqual({ protocolIds: ['w', 'm'] })
    for (const call of mockEnsure.mock.calls) expect(call[0].ts.getTime() - NOW.getTime()).toBe(3 * DAY)
  })

  it('quando_necessário e frequência vazia não contam como não diário (RC6)', async () => {
    await sync([
      { id: 'd', frequency: 'diário', active: true },
      { id: 'q', frequency: 'quando_necessário', active: true },
      { id: 'n', active: true },
    ])
    expect(mockGetWindow).toHaveBeenCalledTimes(1)
  })

  it('só diários ⇒ uma leitura; duplicata na borda das duas leituras é ignorada', async () => {
    await sync([{ id: 'd', frequency: 'diário', active: true }])
    expect(mockGetWindow).toHaveBeenCalledTimes(1)

    jest.clearAllMocks()
    mockGetWindow.mockResolvedValueOnce([{ id: 'x' }]).mockResolvedValueOnce([{ id: 'x' }, { id: 'y' }])
    const core = require('@dosiq/core')
    const spy = jest.spyOn(core, 'buildDoseItemsFromInstances')
    await sync()
    expect(spy.mock.calls[0][0]).toEqual([{ id: 'x' }, { id: 'y' }])
  })

  it('iOS acima do teto: arma no máximo 58, não diários primeiro, prova só do armado nível 1–2 (C-B1, C-B5)', async () => {
    RN.Platform.OS = 'ios'
    const weekly = [1, 2, 3, 4].map((w) => item(`w${w}`, w * 7 * DAY, 'w'))
    mockItems = [...daily('d', 30), ...weekly]
    await sync()
    const ids = scheduledIds()
    expect(ids).toHaveLength(58)
    expect(ids).toEqual(expect.arrayContaining(['w1', 'w2', 'w3']))
    expect(ids).not.toContain('w4')
    // prova: só nível 1 (w1..w3) e 2 (≤ 72 h) — o nível 3 armado fica sem prova (teto menor no
    // próximo sync o expulsa e a prova não se revoga)
    const cut = NOW.getTime() + 72 * 3600000
    const expected = mockItems
      .filter((it) => ['w1', 'w2', 'w3'].includes(it.instanceId) || Date.parse(it.scheduledFor) <= cut)
      .map((it) => it.instanceId)
    expect(new Set(provedIds())).toEqual(new Set(expected))
    for (const id of provedIds()) expect(ids).toContain(id)
  })

  it('diário: cobertura ≥ 72 h mantida (PO-134-6)', async () => {
    mockItems = daily('d', 30)
    await sync()
    const in72 = mockItems.filter((it) => Date.parse(it.scheduledFor) <= NOW.getTime() + 72 * 3600000).map((it) => it.instanceId)
    expect(scheduledIds()).toEqual(expect.arrayContaining(in72))
  })
})
