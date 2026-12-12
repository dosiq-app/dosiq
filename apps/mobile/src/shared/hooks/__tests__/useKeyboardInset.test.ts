import { act, renderHook } from '@testing-library/react-native'
import { Dimensions, Keyboard } from 'react-native'
import { useKeyboardInset } from '../useKeyboardInset'

type Listener = (e?: any) => void
const listeners: Record<string, Listener> = {}

beforeEach(() => {
  jest.spyOn(Keyboard, 'addListener').mockImplementation((event: any, cb: any) => {
    listeners[event] = cb
    return { remove: jest.fn() } as any
  })
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 411, height: 937, scale: 2, fontScale: 1 })
})

afterEach(() => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
  jest.clearAllTimers()
})

const show = (e: any) => act(() => (listeners.keyboardDidShow ?? listeners.keyboardWillShow)(e))
const hide = () => act(() => (listeners.keyboardDidHide ?? listeners.keyboardWillHide)())

describe('useKeyboardInset', () => {
  it('show: distância da base da tela ao topo do teclado; hide volta a 0', () => {
    const { result } = renderHook(() => useKeyboardInset())
    expect(result.current).toBe(0)
    show({ endCoordinates: { screenY: 601, height: 288 } })
    expect(result.current).toBe(336)
    hide()
    expect(result.current).toBe(0)
  })

  it('sem screenY (ou 0) usa a altura do teclado', () => {
    const { result } = renderHook(() => useKeyboardInset())
    show({ endCoordinates: { screenY: 0, height: 300 } })
    expect(result.current).toBe(300)
    show({ endCoordinates: { height: 280 } })
    expect(result.current).toBe(280)
  })

  it('screenY além da tela nunca dá inset negativo', () => {
    const { result } = renderHook(() => useKeyboardInset())
    show({ endCoordinates: { screenY: 1000, height: 0 } })
    expect(result.current).toBe(0)
  })
})
