import { renderHook } from '@testing-library/react-native'

let mockDeviceTz = 'Pacific/Honolulu'
jest.mock('../deviceTimezone', () => ({ useDeviceTimezone: () => mockDeviceTz }))
jest.mock('@platform/storage/nativeStorageAdapter', () => ({
  nativeStorageAdapter: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}), removeItem: jest.fn(async () => {}) },
}))

import { useDoseTimezoneCity } from '../useDoseTimezone'
import { setScheduleTimezoneFromSettings, resetScheduleTimezone } from '../scheduleTimezone'
import { setTravelMode, __resetTravelModeForTests } from '../travelMode'

describe('useDoseTimezoneCity', () => {
  beforeEach(() => {
    resetScheduleTimezone()
    __resetTravelModeForTests()
  })
  afterEach(() => {
    mockDeviceTz = 'Pacific/Honolulu'
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('agenda ainda não carregada (app frio pelo alarme): não afirma fuso', () => {
    const { result } = renderHook(() => useDoseTimezoneCity())
    expect(result.current).toBeNull()
  })

  it('agenda carregada e divergente: cidade da agenda', () => {
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    const { result } = renderHook(() => useDoseTimezoneCity())
    expect(result.current).toBe('Brasília')
  })

  it('agenda carregada e igual ao aparelho: null', () => {
    mockDeviceTz = 'America/Sao_Paulo'
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    const { result } = renderHook(() => useDoseTimezoneCity())
    expect(result.current).toBeNull()
  })

  it('modo viagem no fuso do aparelho: horários exibidos já são os daqui, sem legenda', () => {
    mockDeviceTz = 'Asia/Tokyo'
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    setTravelMode('u1', { homeTz: 'America/Sao_Paulo', travelTz: 'Asia/Tokyo' })
    const { result } = renderHook(() => useDoseTimezoneCity())
    expect(result.current).toBeNull()
  })

  it('modo viagem + horário pronto no fuso da agenda (alarme): legenda de casa', () => {
    mockDeviceTz = 'Asia/Tokyo'
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    setTravelMode('u1', { homeTz: 'America/Sao_Paulo', travelTz: 'Asia/Tokyo' })
    const { result } = renderHook(() => useDoseTimezoneCity('schedule'))
    expect(result.current).toBe('Brasília')
  })
})
