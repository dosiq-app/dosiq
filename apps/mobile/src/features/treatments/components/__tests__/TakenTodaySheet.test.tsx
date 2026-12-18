import { render, fireEvent } from '@testing-library/react-native'
import TakenTodaySheet from '../TakenTodaySheet'

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native')
  return { SafeAreaView: View }
})

const base = { visible: true, summary: 'Ozempic · 0,25 mg · Semanal (Qui)', verb: 'aplicou' as const, origin: 'created' as const, busy: false }

describe('TakenTodaySheet', () => {
  afterEach(() => { jest.clearAllMocks(); jest.clearAllTimers() })

  it('um horário: contexto do tratamento, horário no título, "Sim, já apliquei" confirma', () => {
    const onConfirm = jest.fn()
    const { getByText, getByTestId } = render(
      <TakenTodaySheet {...base} slots={[{ key: 'a', label: '08:00' }]} onConfirm={onConfirm} onDismiss={jest.fn()} />,
    )
    expect(getByText('TRATAMENTO CRIADO')).toBeTruthy()
    expect(getByText('Ozempic · 0,25 mg · Semanal (Qui)')).toBeTruthy()
    expect(getByText('Já aplicou a dose das 08:00 de hoje?')).toBeTruthy()
    expect(getByText('Não apliquei, começo pela próxima')).toBeTruthy()
    expect(getByText('Sim, já apliquei')).toBeTruthy()
    fireEvent.press(getByTestId('taken-today-yes'))
    expect(onConfirm).toHaveBeenCalledWith(['a'])
  })

  it('vários horários: nada pré-marcado, Registrar só com escolha', () => {
    const onConfirm = jest.fn()
    const { getByTestId, getByText } = render(
      <TakenTodaySheet {...base} verb="tomou" origin="updated" slots={[{ key: 'a', label: '08:00' }, { key: 'b', label: '12:00' }]} onConfirm={onConfirm} onDismiss={jest.fn()} />,
    )
    expect(getByText('TRATAMENTO ATUALIZADO')).toBeTruthy()
    expect(getByText('Já tomou alguma dose de hoje?')).toBeTruthy()
    expect(getByText('Nenhuma, começo pela próxima')).toBeTruthy()
    fireEvent.press(getByTestId('taken-today-yes'))
    expect(onConfirm).not.toHaveBeenCalled()
    fireEvent.press(getByTestId('taken-today-slot-12:00'))
    fireEvent.press(getByTestId('taken-today-yes'))
    expect(onConfirm).toHaveBeenCalledWith(['b'])
  })

  it('"Não, começo pela próxima" dispensa sem registrar', () => {
    const onConfirm = jest.fn()
    const onDismiss = jest.fn()
    const { getByTestId } = render(
      <TakenTodaySheet {...base} slots={[{ key: 'a', label: '08:00' }]} onConfirm={onConfirm} onDismiss={onDismiss} />,
    )
    fireEvent.press(getByTestId('taken-today-no'))
    expect(onDismiss).toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('toque fora não fecha nem responde', () => {
    const onConfirm = jest.fn()
    const onDismiss = jest.fn()
    const { getByTestId } = render(
      <TakenTodaySheet {...base} slots={[{ key: 'a', label: '08:00' }]} onConfirm={onConfirm} onDismiss={onDismiss} />,
    )
    expect(getByTestId('taken-today-backdrop', { includeHiddenElements: true }).props.onPress).toBeUndefined()
    expect(onDismiss).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('ontem: título e opções dizem o dia', () => {
    const one = render(<TakenTodaySheet {...base} slots={[{ key: 'y', label: '08:00', yesterday: true }]} onConfirm={jest.fn()} onDismiss={jest.fn()} />)
    expect(one.getByText('Já aplicou a dose de ontem, às 08:00?')).toBeTruthy()
    one.unmount()
    const many = render(
      <TakenTodaySheet {...base} slots={[{ key: 'y', label: '08:00', yesterday: true }, { key: 't', label: '08:00' }]} onConfirm={jest.fn()} onDismiss={jest.fn()} />,
    )
    expect(many.getByText('Já aplicou alguma dessas doses?')).toBeTruthy()
    expect(many.getByText('Ontem, 08:00')).toBeTruthy()
    expect(many.getByText('Hoje, 08:00')).toBeTruthy()
  })
  it('marcação de outra pergunta não vale para os horários desta', () => {
    const onConfirm = jest.fn()
    const props = { ...base, onConfirm, onDismiss: jest.fn() }
    const r = render(<TakenTodaySheet {...props} slots={[{ key: 'a', label: '08:00' }, { key: 'b', label: '12:00' }]} />)
    fireEvent.press(r.getByTestId('taken-today-slot-12:00'))
    r.rerender(<TakenTodaySheet {...props} slots={[{ key: 'c', label: '09:00' }, { key: 'd', label: '21:00' }]} />)
    fireEvent.press(r.getByTestId('taken-today-yes'))
    expect(onConfirm).not.toHaveBeenCalled()
    fireEvent.press(r.getByTestId('taken-today-slot-21:00'))
    fireEvent.press(r.getByTestId('taken-today-yes'))
    expect(onConfirm).toHaveBeenCalledWith(['d'])
  })

  it('registrando: horários não mudam de marcação', () => {
    const r = render(<TakenTodaySheet {...base} busy slots={[{ key: 'a', label: '08:00' }, { key: 'b', label: '12:00' }]} onConfirm={jest.fn()} onDismiss={jest.fn()} />)
    fireEvent.press(r.getByTestId('taken-today-slot-12:00'))
    expect(r.getByTestId('taken-today-slot-12:00').props.accessibilityState).toEqual(expect.objectContaining({ checked: false }))
  })
})
