import { render } from '@testing-library/react-native'
import { Text } from 'react-native'
import FormActions from '../FormActions'

const mockKeyboard = { visible: false }
jest.mock('@shared/hooks/useKeyboardVisible', () => ({ useKeyboardVisible: () => mockKeyboard.visible }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 48, left: 0, right: 0 }) }))

afterEach(() => {
  mockKeyboard.visible = false
  jest.clearAllMocks()
  jest.clearAllTimers()
})

const bottomPad = (node: any) => [].concat(node.props.style).reduce((acc: any, s: any) => ({ ...acc, ...(s || {}) }), {}).paddingBottom

describe('FormActions — inset de baixo e teclado', () => {
  it('teclado fechado: rodapé com footer reserva o inset da barra do sistema', () => {
    const { getByTestId } = render(<FormActions primaryLabel="Continuar" onPrimary={jest.fn()} primaryLoading={false} footer={<Text testID="f">x</Text>} />)
    expect(bottomPad(getByTestId('f').parent.parent)).toBe(48)
  })

  it('teclado aberto: rodapé encosta no teclado (sem inset nem respiro)', () => {
    mockKeyboard.visible = true
    const { getByTestId } = render(<FormActions primaryLabel="Continuar" onPrimary={jest.fn()} primaryLoading={false} footer={<Text testID="f">x</Text>} />)
    expect(bottomPad(getByTestId('f').parent.parent)).toBe(0)
  })
})
