import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native'
import TimezoneMismatchCard from '../TimezoneMismatchCard'

const mockUpdateTimezone = jest.fn()
const mockResync = jest.fn()
const mockToast = jest.fn()
jest.mock('@profile/services/profileService', () => ({
  updateTimezone: (...args: unknown[]) => mockUpdateTimezone(...args),
}))
jest.mock('@platform/alarms/alarmResyncBus', () => ({ triggerAlarmResync: () => mockResync() }))
const mockSetTravelMode = jest.fn()
jest.mock('@shared/timezone', () => ({
  ...jest.requireActual('@shared/timezone'),
  setTravelMode: (...args: unknown[]) => mockSetTravelMode(...args),
}))
const mockLogChoice = jest.fn()
jest.mock('@shared/timezone/timezoneChoiceEvent', () => ({ logTimezoneChoice: (...a: unknown[]) => mockLogChoice(...a) }))
jest.mock('@shared/components/feedback/Toast', () => ({ useToast: () => ({ show: mockToast }) }))

const props = { deviceTz: 'Europe/Lisbon', scheduleTz: 'America/Sao_Paulo', onKeep: jest.fn() }

describe('TimezoneMismatchCard', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('textos: agenda no título, aparelho no subtítulo, "Manter" sem X', () => {
    render(<TimezoneMismatchCard {...props} />)
    expect(screen.getByText('Suas doses seguem o horário de Brasília')).toBeTruthy()
    expect(screen.getByText('Você está em Lisboa agora.')).toBeTruthy()
    expect(screen.getByText('Usar o fuso daqui')).toBeTruthy()
    expect(screen.getByText('Manter Brasília')).toBeTruthy()
  })

  it('"Manter" dispensa sem gravar fuso', () => {
    render(<TimezoneMismatchCard {...props} />)
    fireEvent.press(screen.getByText('Manter Brasília'))
    expect(props.onKeep).toHaveBeenCalledTimes(1)
    expect(mockUpdateTimezone).not.toHaveBeenCalled()
    expect(mockLogChoice).toHaveBeenCalledWith('keep', 'today_card')
  })

  it('cancelar a folha não grava nada', () => {
    render(<TimezoneMismatchCard {...props} />)
    fireEvent.press(screen.getByText('Usar o fuso daqui'))
    fireEvent.press(screen.getByLabelText('Cancelar'))
    expect(mockUpdateTimezone).not.toHaveBeenCalled()
    expect(mockResync).not.toHaveBeenCalled()
    expect(mockLogChoice).toHaveBeenCalledWith('cancel', 'today_card')
  })

  it('viagem: só exibição — não grava fuso nem reagenda alarmes', async () => {
    render(<TimezoneMismatchCard {...props} userId="u1" />)
    fireEvent.press(screen.getByText('Usar o fuso daqui'))
    fireEvent.press(screen.getByLabelText('Estou aqui só de viagem'))
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('Em viagem · horários de Lisboa', { variant: 'success' }))
    expect(mockUpdateTimezone).not.toHaveBeenCalled()
    expect(mockResync).not.toHaveBeenCalled()
    expect(mockLogChoice).toHaveBeenCalledWith('travel', 'today_card')
  })

  it('mudança: grava com regen e reagenda alarmes', async () => {
    mockUpdateTimezone.mockResolvedValue({ success: true, error: null })
    render(<TimezoneMismatchCard {...props} />)
    fireEvent.press(screen.getByText('Usar o fuso daqui'))
    fireEvent.press(screen.getByLabelText('Me mudei para Lisboa'))
    await waitFor(() => expect(mockResync).toHaveBeenCalledTimes(1))
    expect(mockUpdateTimezone).toHaveBeenCalledWith('Europe/Lisbon', { regen: true })
    expect(mockLogChoice).toHaveBeenCalledWith('move', 'today_card')
  })

  it('erro na mudança: toast de erro, sem reagendar, card fica', async () => {
    mockUpdateTimezone.mockResolvedValue({ success: false, error: 'falhou' })
    render(<TimezoneMismatchCard {...props} />)
    fireEvent.press(screen.getByText('Usar o fuso daqui'))
    fireEvent.press(screen.getByLabelText('Me mudei para Lisboa'))
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('falhou', { variant: 'error' }))
    expect(mockResync).not.toHaveBeenCalled()
    expect(mockLogChoice).not.toHaveBeenCalled()
    expect(screen.getByText('Usar o fuso daqui')).toBeTruthy()
  })
})

describe('TimezoneMismatchCard — modo viagem', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('"viagem" liga a exibição com o fuso de casa', async () => {
    const spy = mockSetTravelMode
    render(<TimezoneMismatchCard {...props} userId="u1" />)
    fireEvent.press(screen.getByText('Usar o fuso daqui'))
    fireEvent.press(screen.getByLabelText('Estou aqui só de viagem'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith('u1', { homeTz: 'America/Sao_Paulo', travelTz: 'Europe/Lisbon', startedOnTz: 'Europe/Lisbon' }))
  })

  it('viagem seguindo para outro fuso preserva a casa original', async () => {
    const spy = mockSetTravelMode
    render(<TimezoneMismatchCard deviceTz="Europe/Lisbon" scheduleTz="Asia/Tokyo" travelHomeTz="America/Sao_Paulo" userId="u1" onKeep={jest.fn()} />)
    fireEvent.press(screen.getByText('Usar o fuso daqui'))
    fireEvent.press(screen.getByLabelText('Estou aqui só de viagem'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith('u1', { homeTz: 'America/Sao_Paulo', travelTz: 'Europe/Lisbon', startedOnTz: 'Europe/Lisbon' }))
  })

  it('"Me mudei" apaga a lembrança', async () => {
    const spy = mockSetTravelMode
    mockUpdateTimezone.mockResolvedValue({ success: true })
    render(<TimezoneMismatchCard {...props} userId="u1" />)
    fireEvent.press(screen.getByText('Usar o fuso daqui'))
    fireEvent.press(screen.getByLabelText('Me mudei para Lisboa'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith('u1', null))
    expect(mockUpdateTimezone).toHaveBeenCalledWith('Europe/Lisbon', { regen: true })
  })

  it('de volta para casa: desliga a viagem direto, sem folha e sem gravar nada', async () => {
    const spy = mockSetTravelMode
    const onKeep = jest.fn()
    render(<TimezoneMismatchCard deviceTz="America/Sao_Paulo" scheduleTz="Asia/Tokyo" returnHomeTz="America/Sao_Paulo" userId="u1" onKeep={onKeep} />)
    expect(screen.getByText('A viagem acabou?')).toBeTruthy()
    expect(screen.getByText('Seu aparelho voltou ao horário de Brasília. Os horários ainda aparecem no de Tokyo.')).toBeTruthy()
    fireEvent.press(screen.getByText('Sair do modo viagem'))
    await waitFor(() => expect(spy).toHaveBeenCalledWith('u1', null))
    expect(mockToast).toHaveBeenCalledWith('Modo viagem desligado', { variant: 'success' })
    expect(mockUpdateTimezone).not.toHaveBeenCalled()
    expect(mockResync).not.toHaveBeenCalled()
    expect(mockLogChoice).toHaveBeenCalledWith('return_home', 'today_card')
    fireEvent.press(screen.getByText('Agora não'))
    expect(onKeep).toHaveBeenCalledTimes(1)
    expect(mockLogChoice).toHaveBeenCalledWith('not_now', 'today_card')
  })
})
