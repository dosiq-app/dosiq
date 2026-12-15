// Regressão AP-266: DoseListItem crashava ao renderizar dose tomada (taken_at presente).
// Causa raiz: _formatTakenTime dependia de formatLocalDate (core, retorna só YYYY-MM-DD)
// + split(' ')[1] → undefined → TypeError. Fix: getUserTime(parseISO(takenAt)).
import { act, render } from '@testing-library/react-native'
import { AppState } from 'react-native'
import DoseListItem from '../DoseListItem'

describe('DoseListItem', () => {
  const originalAppState = AppState.currentState

  afterEach(() => {
    jest.useRealTimers()
    jest.clearAllMocks()
    Object.defineProperty(AppState, 'currentState', { value: originalAppState, configurable: true })
  })

  it('renderiza dose tomada (taken_at presente) sem lançar', () => {
    const dose = {
      status: 'done',
      taken_at: '2026-07-06T11:00:00Z',
      scheduledTime: '08:00',
      medicine: { name: 'Losartana', dosage_per_pill: 50, dosage_unit: 'mg' },
      protocol: { dosage_per_intake: 1 },
    }
    expect(() => render(<DoseListItem dose={dose} onRegister={() => {}} />)).not.toThrow()
  })

  it('renderiza dose pendente sem taken_at', () => {
    const dose = {
      status: 'pending',
      scheduledTime: '08:00',
      medicine: { name: 'Losartana', dosage_per_pill: 50, dosage_unit: 'mg' },
      protocol: { dosage_per_intake: 1 },
    }
    const { getByText } = render(<DoseListItem dose={dose} onRegister={() => {}} />)
    expect(getByText('08:00')).toBeTruthy()
  })
  it('botão Tomar aparece ao entrar na janela de ±2h com o card montado, sem recarga', () => {
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
    jest.useFakeTimers({ now: new Date('2026-12-10T13:59:30Z') }) // 10:59:30 em SP
    const dose = {
      status: 'pending',
      scheduledTime: '13:00',
      medicine: { name: 'Losartana', dosage_per_pill: 50, dosage_unit: 'mg' },
      protocol: { dosage_per_intake: 1 },
    }
    const { queryByText } = render(<DoseListItem dose={dose} onRegister={() => {}} />)
    expect(queryByText('Tomar')).toBeNull()

    act(() => { jest.advanceTimersByTime(60 * 1000) }) // 11:00:30 — dentro da janela
    expect(queryByText('Tomar')).toBeTruthy()
  })
})
