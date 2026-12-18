import { formatScreenIntakeDose, resolvePenDevice } from '../usePenDevice'

let mockSnapshot: any = { status: 'idle', strengths: null, byRegistration: null, reason: null }
jest.mock('@shared/hooks/useCmedStrengths', () => ({
  useCmedStrengths: () => mockSnapshot,
  getCmedStrengthsSnapshot: () => mockSnapshot,
}))

const READY = {
  status: 'ready',
  // posição 0 = caneta de uso único (lv 0,5); posição 1 = multidose (dd); posição 2 = frasco
  strengths: {
    version: '1',
    medCount: 3,
    dict: { u: ['mg/ml', 'ui/ml'], ds: [], f: [], c: [], l: [], iu: [] },
    items: [
      [[10, 0, null, null, null, null, 'R1', 0.5, 0, null, []]],
      [[1.34, 0, null, null, null, null, 'R2', null, 0, null, [0.25, 0.5, 1]]],
      [[100, 1, null, null, null, null, 'R3', null, 0, null, []]],
    ],
  },
  byRegistration: new Map([['R1', 0], ['R2', 1], ['R3', 2]]),
  reason: null,
}

const mounjaro = { presentation: 'injetavel', dosage_per_pill: 10, dosage_unit: 'mg/ml', anvisa_registration: 'R1' }
const ozempic = { presentation: 'injetavel', dosage_per_pill: 1.34, dosage_unit: 'mg/ml', anvisa_registration: 'R2' }
const insulina = { presentation: 'injetavel', dosage_per_pill: 100, dosage_unit: 'ui/ml', units_per_ml: 100, anvisa_registration: 'R3' }

describe('formatScreenIntakeDose (PO-135-13)', () => {
  afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers() })

  it('sidecar pronto: caneta sem mL, frasco com mL', () => {
    mockSnapshot = READY
    expect(resolvePenDevice(mounjaro)).toBe('caneta_unica')
    expect(resolvePenDevice(ozempic)).toBe('caneta_multi')
    expect(resolvePenDevice(insulina)).toBe('frasco')
    expect(formatScreenIntakeDose(2.5, 'mg', mounjaro)).not.toMatch(/mL/)
    expect(formatScreenIntakeDose(0.5, 'mg', ozempic)).not.toMatch(/mL/)
    expect(formatScreenIntakeDose(10, 'UI', insulina)).toMatch(/mL/)
  })

  it('sidecar indisponível ou sem registro ⇒ como hoje (com mL)', () => {
    mockSnapshot = { status: 'unavailable', strengths: null, byRegistration: null, reason: 'offline' }
    expect(formatScreenIntakeDose(0.5, 'mg', ozempic)).toMatch(/≈ .*mL/)
    mockSnapshot = READY
    expect(formatScreenIntakeDose(0.5, 'mg', { ...ozempic, anvisa_registration: null })).toMatch(/≈ .*mL/)
  })
})
