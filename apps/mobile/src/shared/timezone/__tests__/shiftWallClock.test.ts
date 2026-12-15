import { shiftWallClock } from '../shiftWallClock'

describe('shiftWallClock', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('07:45 de São Paulo = 10:45 de Lisboa (dezembro)', () => {
    expect(shiftWallClock({ date: '2026-12-16', time: '07:45' }, 'America/Sao_Paulo', 'Europe/Lisbon')).toEqual({ date: '2026-12-16', time: '10:45' })
  })
  it('vira o dia: 22:00 de São Paulo = 10:00 do dia seguinte em Tóquio', () => {
    expect(shiftWallClock({ date: '2026-12-16', time: '22:00' }, 'America/Sao_Paulo', 'Asia/Tokyo')).toEqual({ date: '2026-12-17', time: '10:00' })
  })
  it('mesmo fuso ou hora inválida: devolve a entrada', () => {
    const at = { date: '2026-12-16', time: '07:45' }
    expect(shiftWallClock(at, 'Europe/Lisbon', 'Europe/Lisbon')).toBe(at)
    expect(shiftWallClock({ date: '2026-12-16', time: 'x' }, 'America/Sao_Paulo', 'Europe/Lisbon')).toEqual({ date: '2026-12-16', time: 'x' })
  })
})
