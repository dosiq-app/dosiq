import React from 'react'
import { render, screen } from '@testing-library/react-native'

let mockDeviceTz = 'Europe/Lisbon'
jest.mock('../deviceTimezone', () => ({ useDeviceTimezone: () => mockDeviceTz, getDeviceTimezoneNow: () => mockDeviceTz }))
jest.mock('@platform/storage/nativeStorageAdapter', () => ({
  nativeStorageAdapter: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}), removeItem: jest.fn(async () => {}) },
}))

import { AlarmTimeText } from '../AlarmTimeText'
import { instantToClock } from '../instantToClock'
import { setScheduleTimezoneFromSettings, resetScheduleTimezone } from '../scheduleTimezone'
import { setTravelMode, __resetTravelModeForTests } from '../travelMode'

// 06:25 em São Paulo (UTC-3) = 09:25Z = 09:25 em Lisboa (UTC+0 em dezembro).
const AT = '2026-12-15T09:25:00Z'

describe('AlarmTimeText', () => {
  beforeEach(() => {
    resetScheduleTimezone()
    __resetTravelModeForTests()
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
  })
  afterEach(() => {
    mockDeviceTz = 'Europe/Lisbon'
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('em viagem: hora convertida para a viagem + aviso de modo viagem', () => {
    setTravelMode('u1', { homeTz: 'America/Sao_Paulo', travelTz: 'Europe/Lisbon' })
    render(<AlarmTimeText time="06:25" scheduledFor={AT} captionColor="#fff" />)
    expect(screen.getByText('09:25')).toBeTruthy()
    expect(screen.getByText('Em viagem · horário de Lisboa', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.queryByText('06:25')).toBeNull()
    expect(screen.getByLabelText('9 horas e 25 minutos, horário de Lisboa, em viagem')).toBeTruthy()
  })

  it('em viagem com offset ≠ 0 (Tóquio): converte de fato', () => {
    setTravelMode('u1', { homeTz: 'America/Sao_Paulo', travelTz: 'Asia/Tokyo' })
    render(<AlarmTimeText time="06:25" scheduledFor={AT} captionColor="#fff" />)
    expect(screen.getByText('18:25')).toBeTruthy()
  })

  it('sem viagem e aparelho fora de casa: horário de casa com legenda', () => {
    render(<AlarmTimeText time="06:25" scheduledFor={AT} captionColor="#fff" />)
    expect(screen.getByText('06:25')).toBeTruthy()
    expect(screen.getByText('horário de Brasília', { includeHiddenElements: true })).toBeTruthy()
  })

  it('em viagem sem instante (payload antigo): mantém casa com legenda', () => {
    setTravelMode('u1', { homeTz: 'America/Sao_Paulo', travelTz: 'Europe/Lisbon' })
    render(<AlarmTimeText time="06:25" scheduledFor={null} captionColor="#fff" />)
    expect(screen.getByText('06:25')).toBeTruthy()
    expect(screen.getByText('horário de Brasília', { includeHiddenElements: true })).toBeTruthy()
  })

  it.each([[null], [''], ['não-é-data']])('instantToClock(%s) → null', (iso) => {
    expect(instantToClock(iso as string | null, 'Europe/Lisbon')).toBeNull()
  })
})
