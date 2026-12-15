import { act, renderHook } from '@testing-library/react-native'

let mockDeviceTz: string | null = null
jest.mock('@dosiq/core', () => ({
  ...jest.requireActual('@dosiq/core'),
  getDeviceTimezone: () => mockDeviceTz,
}))

import { useDeviceTimezone } from '../deviceTimezone'
import { setScheduleTimezoneFromSettings, __resetScheduleTimezoneForTests } from '../scheduleTimezone'

describe('useDeviceTimezone', () => {
  afterEach(() => {
    jest.clearAllMocks()
    mockDeviceTz = null
    __resetScheduleTimezoneForTests()
  })

  it('leitura válida do aparelho: devolve o fuso do aparelho', () => {
    mockDeviceTz = 'Europe/Lisbon'
    const { result } = renderHook(() => useDeviceTimezone())
    expect(result.current).toBe('Europe/Lisbon')
  })

  it('sem leitura válida: acompanha o fuso da agenda quando os ajustes carregam (não congela no padrão)', () => {
    mockDeviceTz = null
    const { result } = renderHook(() => useDeviceTimezone())
    expect(result.current).toBe('America/Sao_Paulo')

    act(() => setScheduleTimezoneFromSettings({ timezone: 'America/Manaus' }))
    expect(result.current).toBe('America/Manaus')
  })
})
