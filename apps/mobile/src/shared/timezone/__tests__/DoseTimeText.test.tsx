import React from 'react'
import { render, screen } from '@testing-library/react-native'
import { DoseTimeText, DoseTimezoneListCaption } from '../DoseTimeText'

let mockCity: string | null = null
jest.mock('../useDoseTimezone', () => ({ useDoseTimezoneCity: () => mockCity }))

describe('DoseTimeText', () => {
  afterEach(() => {
    mockCity = null
    jest.clearAllMocks()
  })

  it('fusos divergentes: legenda sob o horário e fuso no leitor de tela', () => {
    mockCity = 'São Paulo'
    render(<DoseTimeText time="08:00" text="Horário agendado: 08:00" withCaption />)
    expect(screen.getByText('horário de São Paulo', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.getByLabelText('Horário agendado: 8 horas, horário de São Paulo')).toBeTruthy()
  })

  it('linha de lista: sem legenda visível, fuso só no leitor de tela', () => {
    mockCity = 'Lisboa'
    render(<DoseTimeText time="21:30" />)
    expect(screen.queryByText('horário de Lisboa', { includeHiddenElements: true })).toBeNull()
    expect(screen.getByLabelText('21 horas e 30 minutos, horário de Lisboa')).toBeTruthy()
  })

  it('fusos iguais: nada sobre fuso', () => {
    render(<DoseTimeText time="08:00" withCaption />)
    expect(screen.queryByText(/horário de/, { includeHiddenElements: true })).toBeNull()
    expect(screen.getByLabelText('8 horas')).toBeTruthy()
  })
})

describe('DoseTimezoneListCaption', () => {
  afterEach(() => {
    mockCity = null
  })

  it('aparece só com fusos divergentes', () => {
    mockCity = 'São Paulo'
    const { rerender } = render(<DoseTimezoneListCaption />)
    expect(screen.getByText('Horários de São Paulo')).toBeTruthy()
    mockCity = null
    rerender(<DoseTimezoneListCaption />)
    expect(screen.queryByText(/Horários de/)).toBeNull()
  })
})
