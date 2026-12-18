import { renderHook, act, waitFor } from '@testing-library/react-native'
import { useFormChangeReview } from '../useFormChangeReview'

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => {
    require('react').useEffect(() => {
      cb()
    }, [cb])
  },
  useIsFocused: () => true,
}))
jest.mock('@treatments/services/protocolService', () => ({
  protocolService: { getByMedicineId: jest.fn(), getById: jest.fn(), update: jest.fn() },
}))
jest.mock('@platform/alarms/alarmResyncBus', () => ({ resyncAlarmsAndWait: jest.fn(() => Promise.resolve(true)) }))
jest.mock('@shared/utils/haptics', () => ({ successHaptic: jest.fn(), errorHaptic: jest.fn() }))
// Mounjaro 2,5 mg dose única no registro 112600202.
jest.mock('@shared/hooks/useCmedStrengths', () => ({
  useCmedStrengths: () => ({
    status: 'ready',
    strengths: { version: '1', medCount: 1, dict: { u: ['mg/ml'], ds: [], f: [], c: [], l: [], iu: [] }, items: [[[5, 0, null, null, null, null, '112600202', 0.5, 0, null, []]]] },
    byRegistration: new Map([['112600202', 0]]),
    reason: null,
  }),
  getCmedStrengthsSnapshot: () => ({ status: 'idle', strengths: null, byRegistration: null, reason: null }),
}))

const mockService = jest.requireMock('@treatments/services/protocolService').protocolService
const mockResync = jest.requireMock('@platform/alarms/alarmResyncBus').resyncAlarmsAndWait

const before = { id: 'm1', presentation: 'comprimido', dosage_per_pill: 2.5, dosage_unit: 'mg', anvisa_registration: '112600202' }
const after = { ...before, presentation: 'injetavel', dosage_per_pill: 5, dosage_unit: 'mg/ml', concentration_volume_ml: 0.5 }
const proto = (id: string) => ({ id, name: `T${id}`, active: true, dosage_per_intake: 1, intake_unit: null })
const nav = () => ({ goBack: jest.fn(), push: jest.fn() })

afterEach(() => {
  jest.clearAllMocks()
  jest.clearAllTimers()
})

async function open(protocols: any[], steps: any = []) {
  mockService.getByMedicineId.mockResolvedValue(protocols)
  mockService.getById.mockImplementation((id: string) => Promise.resolve({ id, titration_steps: steps }))
  const navigation = nav()
  const hook = renderHook(() => useFormChangeReview({ navigation, before }))
  await act(async () => {
    await hook.result.current.afterUpdate(after)
  })
  return { ...hook, navigation }
}

describe('useFormChangeReview — "Usar {dose}"', () => {
  it('sem escada ⇒ oferece a conversão', async () => {
    const { result } = await open([proto('p1')])
    expect(result.current.current?.conversion).toEqual({ dose: 2.5, intakeUnit: 'mg' })
  })
  it('com escada ⇒ sem conversão', async () => {
    const { result } = await open([proto('p1')], [{ id: 's1' }])
    expect(result.current.current?.conversion).toBeNull()
  })
  it('falha ao ler a escada ⇒ sem conversão', async () => {
    mockService.getByMedicineId.mockResolvedValue([proto('p1')])
    mockService.getById.mockRejectedValue(new Error('net'))
    const { result } = renderHook(() => useFormChangeReview({ navigation: nav(), before }))
    await act(async () => {
      await result.current.afterUpdate(after)
    })
    expect(result.current.current?.conversion).toBeNull()
  })
  it('toque grava a dose do item, rearma alarmes e fecha no último', async () => {
    mockService.update.mockResolvedValue({ id: 'p1' })
    const { result, navigation } = await open([proto('p1')])
    await act(async () => {
      await result.current.applyConversion()
    })
    expect(mockService.update).toHaveBeenCalledWith('p1', { dosage_per_intake: 2.5, intake_unit: 'mg' }, expect.objectContaining({ previous: expect.objectContaining({ id: 'p1' }) }))
    expect(mockResync).toHaveBeenCalled()
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
  })
  it('falha ⇒ fila fica, erro só no item que falhou', async () => {
    mockService.update.mockRejectedValue(new Error('offline'))
    const { result, navigation } = await open([proto('p1'), proto('p2')])
    await act(async () => {
      await result.current.applyConversion()
    })
    expect(result.current.current?.protocol.id).toBe('p1')
    expect(result.current.applyError).toBe(true)
    expect(navigation.goBack).not.toHaveBeenCalled()
    act(() => result.current.skip())
    await waitFor(() => expect(result.current.current?.protocol.id).toBe('p2'))
    expect(result.current.applyError).toBe(false)
  })
})
