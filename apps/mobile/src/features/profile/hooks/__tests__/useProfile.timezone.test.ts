import { renderHook, act, waitFor } from '@testing-library/react-native'
import { useProfile } from '../useProfile'

const mockTriggerAlarmResync = jest.fn()
const mockUpdateTimezone = jest.fn()

jest.mock('@platform/alarms/alarmResyncBus', () => ({
  triggerAlarmResync: () => mockTriggerAlarmResync(),
}))
jest.mock('@platform/analytics/productAnalytics', () => ({ setMode: jest.fn() }))
jest.mock('../../services/profileService', () => ({
  getCurrentUser: jest.fn(async () => ({ data: { id: 'u1', email: 'a@b.c' }, error: null })),
  getUserSettings: jest.fn(async () => ({ data: { timezone: 'America/Sao_Paulo' }, error: null })),
  getProfile: jest.fn(async () => ({ data: null, error: null })),
  updateTimezone: (...args: unknown[]) => mockUpdateTimezone(...args),
  hasFuturePendingDoses: jest.fn(async () => false),
  generateTelegramToken: jest.fn(),
}))

describe('useProfile.updateTimezone — alarmes locais seguem o fuso da agenda', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('troca salva → reagenda os alarmes', async () => {
    mockUpdateTimezone.mockResolvedValueOnce({ success: true, error: null })
    const { result } = renderHook(() => useProfile())
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => {
      await result.current.updateTimezone('Europe/Lisbon', { regen: false })
    })
    expect(mockTriggerAlarmResync).toHaveBeenCalledTimes(1)
  })

  it('troca recusada → não reagenda', async () => {
    mockUpdateTimezone.mockResolvedValueOnce({ success: false, error: 'Fuso horário inválido. Escolha outro da lista.' })
    const { result } = renderHook(() => useProfile())
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => {
      await result.current.updateTimezone('Marte/Olympus', { regen: false })
    })
    expect(mockTriggerAlarmResync).not.toHaveBeenCalled()
  })
})
