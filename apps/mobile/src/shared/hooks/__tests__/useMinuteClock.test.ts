import { renderHook } from '@testing-library/react-native'
import { useMinuteClock } from '../useMinuteClock'

describe('useMinuteClock', () => {
  afterEach(() => {
    jest.useRealTimers()
    jest.clearAllMocks()
  })

  it('troca de fuso reflete na hora render seguinte, sem esperar o tick do minuto', () => {
    jest.useFakeTimers({ now: new Date('2026-12-10T15:00:00Z') })
    const { result, rerender } = renderHook(({ tz }) => useMinuteClock(tz), {
      initialProps: { tz: 'America/Sao_Paulo' },
    })
    expect(result.current.getHours()).toBe(12)

    rerender({ tz: 'Asia/Tokyo' })
    expect(result.current.getHours()).toBe(0)
  })
})
