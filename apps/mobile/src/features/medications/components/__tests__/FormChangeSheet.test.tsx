import { render, fireEvent } from '@testing-library/react-native'
import FormChangeSheet from '../FormChangeSheet'

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native')
  return { SafeAreaView: View }
})

const item = {
  protocol: { id: 'p1', name: 'Mounjaro' },
  formChanged: true,
  fromLabel: 'comprimido',
  toLabel: 'injetável',
  warnings: [],
  conversion: { dose: 5, intakeUnit: 'mg' as const },
}
const handlers = () => ({ onReview: jest.fn(), onDismiss: jest.fn(), onApplyConversion: jest.fn() })

afterEach(() => jest.clearAllMocks())

describe('FormChangeSheet — "Usar {dose}"', () => {
  it('gravando ⇒ "Revisar" e "Agora não" não respondem', () => {
    const h = handlers()
    const r = render(<FormChangeSheet item={item} applying {...h} />)
    fireEvent.press(r.getByTestId('form-change-review'))
    fireEvent.press(r.getByTestId('form-change-dismiss'))
    fireEvent.press(r.getByTestId('form-change-use-conversion'))
    expect(h.onReview).not.toHaveBeenCalled()
    expect(h.onDismiss).not.toHaveBeenCalled()
    expect(h.onApplyConversion).not.toHaveBeenCalled()
  })
  it('falha ao gravar ⇒ mensagem na folha', () => {
    const r = render(<FormChangeSheet item={item} applyError {...handlers()} />)
    expect(r.getByTestId('form-change-apply-error')).toBeTruthy()
  })
  it('sem falha ⇒ sem mensagem', () => {
    const r = render(<FormChangeSheet item={item} {...handlers()} />)
    expect(r.queryByTestId('form-change-apply-error')).toBeNull()
  })
})
