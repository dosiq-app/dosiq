// useKeyboardInset — quanto o teclado cobre a partir da base da tela (px); 0 com o teclado fechado.
//
// Android edge-to-edge: o app desenha até a base da tela e a janela não encolhe com o teclado. A
// distância entre a base da tela e o topo do teclado (`screenY`) é o espaço a reservar embaixo do
// rodapé. Não depende da medição de layout da própria view — o `KeyboardAvoidingView` do RN refaz a
// conta com o frame dela e pode ficar com sobra depois que o teclado fecha.

import { useEffect, useState } from 'react'
import { Dimensions, Keyboard, Platform } from 'react-native'

export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0)

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const fromTop = e?.endCoordinates?.screenY
      const screen = Dimensions.get('screen').height
      setInset(typeof fromTop === 'number' && fromTop > 0 ? Math.max(0, screen - fromTop) : e?.endCoordinates?.height ?? 0)
    })
    const hideSub = Keyboard.addListener(hideEvent, () => setInset(0))
    return () => {
      showSub.remove()
      hideSub.remove()
    }
  }, [])

  return inset
}
