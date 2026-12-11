import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import {
  type ReportDose,
  dayShiftOf,
  detectConcentratedGaps,
  detectTimingShift,
  timingKey,
} from '../reportDetectors'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

const MIN = 60_000
const BASE = Date.parse('2026-11-08T23:00:00Z') // 20:00 em SP

function dose(i: number, over: Partial<ReportDose> & { devMin?: number | null } = {}): ReportDose {
  const scheduledForMs = BASE + i * 24 * 60 * MIN
  const { devMin = 0, ...rest } = over
  const status = over.status ?? 'taken'
  return {
    protocolId: 'p1',
    medicineId: 'm1',
    medicineName: 'Losartana',
    scheduleTime: '20:00',
    scheduledForMs,
    toleranceMinutes: 30,
    takenAtMs: status === 'taken' && devMin !== null ? scheduledForMs + devMin * MIN : null,
    status,
    ...rest,
  }
}

const series = (devs: Array<number | 'missed'>, over: Partial<ReportDose> = {}) =>
  devs.map((d, i) => (d === 'missed' ? dose(i, { ...over, status: 'missed' }) : dose(i, { ...over, devMin: d })))

describe('detectTimingShift (H)', () => {
  it('H1: 5 tomadas por volta de 21:45 ⇒ propõe 21:45', () => {
    const shift = detectTimingShift(series([100, 105, 110, 105, 100]))
    expect(shift).toMatchObject({ scheduleTime: '20:00', proposedTime: '21:45', direction: 'later', samples: 5 })
  })

  it('H2: antes do horário ⇒ earlier', () => {
    const shift = detectTimingShift(series([-75, -75, -80, -70, -75], { scheduleTime: '08:00' }))
    expect(shift).toMatchObject({ proposedTime: '06:45', direction: 'earlier' })
  })

  it('4 amostras ⇒ não dispara; 5 ⇒ dispara', () => {
    expect(detectTimingShift(series([100, 100, 100, 100]))).toBeNull()
    expect(detectTimingShift(series([100, 100, 100, 100, 100]))).not.toBeNull()
  })

  it('58 % ⇒ não; 60 % ⇒ sim (proporção sobre as tomadas)', () => {
    // 6 de 10 tomadas deslocadas (60 %)
    expect(detectTimingShift(series([100, 100, 100, 100, 100, 100, 0, 0, 0, 0]))).toMatchObject({ proposedTime: '21:45' })
    // 7 de 12 ≈ 58,3 %
    expect(detectTimingShift(series([100, 100, 100, 100, 100, 100, 100, 0, 0, 0, 0, 0]))).toBeNull()
  })

  it('dose perdida não entra no denominador do H (é assunto do L)', () => {
    expect(detectTimingShift(series([100, 100, 100, 100, 100, 'missed', 'missed', 'missed', 'missed', 'missed']))).not.toBeNull()
  })

  it('IQR 30 ⇒ sim; 31 ⇒ não', () => {
    // quartis (interp. linear, n=5): q1 = s[1], q3 = s[3]
    expect(detectTimingShift(series([60, 60, 75, 90, 90]))).not.toBeNull()
    expect(detectTimingShift(series([60, 60, 75, 91, 91]))).toBeNull()
  })

  it('lados mistos ⇒ não dispara', () => {
    expect(detectTimingShift(series([100, 100, 100, 100, 100, -40]))).toBeNull()
  })

  it('desvio de hábito é 30 min fixos: 30 ⇒ não; 31 ⇒ sim', () => {
    expect(detectTimingShift(series([30, 30, 30, 30, 30]))).toBeNull()
    expect(detectTimingShift(series([31, 31, 31, 31, 31]))).not.toBeNull()
  })

  it('independe da tolerância da dose (120 min, tomadas a +45 ⇒ propõe +45)', () => {
    expect(detectTimingShift(series([45, 45, 45, 45, 45], { toleranceMinutes: 120 }))).toMatchObject({ proposedTime: '20:45' })
    expect(detectTimingShift(series([45, 45, 45, 45, 45], { toleranceMinutes: null }))).toMatchObject({ proposedTime: '20:45' })
  })

  it('IQR e mediana medem só as tomadas deslocadas', () => {
    expect(detectTimingShift(series([45, 45, 45, 50, 45, 45, 0, -5, 5, 0]))).toMatchObject({ proposedTime: '20:45' })
  })

  it('supressão de 28 d pelo par protocolo × horário', () => {
    const doses = series([100, 100, 100, 100, 100])
    expect(detectTimingShift(doses, new Set([timingKey('p1', '20:00')]))).toBeNull()
    expect(detectTimingShift(doses, new Set([timingKey('p1', '08:00')]))).not.toBeNull()
  })

  it('atravessa a meia-noite (23:30 + 60 ⇒ 00:30)', () => {
    expect(detectTimingShift(series([60, 60, 60, 60, 60], { scheduleTime: '23:30' }))).toMatchObject({ proposedTime: '00:30' })
  })

  it('pulada/pausada ficam fora do denominador', () => {
    const doses = [...series([100, 100, 100, 100, 100]), dose(9, { status: 'skipped_user' }), dose(10, { status: 'skipped_paused' })]
    expect(detectTimingShift(doses)).toMatchObject({ due: 5 })
  })

  it('propriedade: proposto vem só das tomadas — múltiplo de 15 e dentro de agendado ± mediana arredondada', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -600, max: 600 }), { minLength: 0, maxLength: 20 }), (devs) => {
        const shift = detectTimingShift(series(devs))
        if (!shift) return
        const [h, m] = shift.proposedTime.split(':').map(Number)
        expect(m % 15).toBe(0)
        expect(h).toBeLessThan(24)
        expect(shift.samples).toBeGreaterThanOrEqual(5)
        const sorted = [...devs].sort((a, b) => a - b)
        const allSameSide = shift.direction === 'later' ? sorted[sorted.length - 1] > 30 : sorted[0] < -30
        expect(allSameSide).toBe(true)
      })
    )
  })
})

describe('dayShiftOf', () => {
  it.each([
    ['04:59', 'night'],
    ['05:00', 'morning'],
    ['11:59', 'morning'],
    ['12:00', 'afternoon'],
    ['17:59', 'afternoon'],
    ['18:00', 'night'],
    ['xx', null],
  ])('%s ⇒ %s', (t, s) => expect(dayShiftOf(t)).toBe(s))
})

describe('detectConcentratedGaps (L)', () => {
  const night = (status: string, i: number, over: Partial<ReportDose> = {}) => dose(i, { status, scheduleTime: '21:00', ...over })

  it('L1: 3 de 5 doses da noite sem registro (2 remédios)', () => {
    const doses = [
      night('missed', 0),
      night('missed', 1, { medicineId: 'm2', medicineName: 'Metformina', protocolId: 'p2' }),
      night('missed', 2, { medicineId: 'm3', medicineName: 'Atorvastatina', protocolId: 'p3' }),
      night('taken', 3, { medicineId: 'm2', medicineName: 'Metformina', protocolId: 'p2' }),
      night('taken', 4, { medicineId: 'm3', medicineName: 'Atorvastatina', protocolId: 'p3' }),
    ]
    expect(detectConcentratedGaps(doses)).toMatchObject({ kind: 'shift', shift: 'night', missed: 3, due: 5 })
  })

  it('L2: remédio com 3 de 6 sem registro em turnos diferentes', () => {
    const doses = [
      dose(0, { status: 'missed', scheduleTime: '08:00' }),
      dose(1, { status: 'missed', scheduleTime: '14:00' }),
      dose(2, { status: 'missed', scheduleTime: '21:00' }),
      dose(3, { status: 'taken', scheduleTime: '08:00' }),
      dose(4, { status: 'taken', scheduleTime: '14:00' }),
      dose(5, { status: 'taken', scheduleTime: '21:00' }),
    ]
    expect(detectConcentratedGaps(doses)).toMatchObject({ kind: 'medicine', medicineName: 'Losartana', missed: 3, due: 6 })
  })

  it('mesmo remédio em 2 tratamentos ⇒ cada tratamento é um grupo (denominador não se soma)', () => {
    const doses = [
      dose(0, { status: 'missed', scheduleTime: '08:00' }),
      dose(1, { status: 'missed', scheduleTime: '14:00' }),
      dose(2, { status: 'taken', scheduleTime: '21:00' }),
      dose(3, { status: 'taken', scheduleTime: '08:00', protocolId: 'p2' }),
      dose(4, { status: 'taken', scheduleTime: '14:00', protocolId: 'p2' }),
      dose(5, { status: 'taken', scheduleTime: '21:00', protocolId: 'p2' }),
    ]
    expect(detectConcentratedGaps(doses)).toMatchObject({ kind: 'medicine', protocolId: 'p1', missed: 2, due: 3 })
  })

  it('1 sem registro ⇒ nada; 2 de 6 (33 %) ⇒ nada; 2 de 5 (40 %) ⇒ dispara; 3 de 7 ⇒ dispara', () => {
    const taken = (from: number, n: number) => Array.from({ length: n }, (_, i) => night('taken', from + i))
    expect(detectConcentratedGaps([night('missed', 0), night('taken', 1)])).toBeNull()
    expect(detectConcentratedGaps([night('missed', 0), night('missed', 1), ...taken(2, 4)])).toBeNull()
    expect(detectConcentratedGaps([night('missed', 0), night('missed', 1), ...taken(2, 3)])).not.toBeNull()
    expect(detectConcentratedGaps([night('missed', 0), night('missed', 1), night('missed', 2), ...taken(3, 4)])).not.toBeNull()
  })

  it('L3: sem sem-registro ⇒ nada; pulada não conta como lacuna nem no denominador', () => {
    expect(detectConcentratedGaps([night('taken', 0), night('skipped_user', 1), night('skipped_paused', 2)])).toBeNull()
  })

  it('propriedade: gatilho implica ≥2 e ≥40 %', () => {
    const statusArb = fc.constantFrom('taken', 'missed', 'skipped_user')
    const timeArb = fc.constantFrom('07:00', '13:00', '21:00')
    fc.assert(
      fc.property(fc.array(fc.tuple(statusArb, timeArb, fc.constantFrom('m1', 'm2')), { maxLength: 30 }), (rows) => {
        const doses = rows.map(([status, scheduleTime, med], i) => dose(i, { status, scheduleTime, medicineId: med, medicineName: med }))
        const gaps = detectConcentratedGaps(doses)
        if (!gaps) return
        expect(gaps.missed).toBeGreaterThanOrEqual(2)
        expect(gaps.missed / gaps.due).toBeGreaterThanOrEqual(0.4)
      })
    )
  })
})
