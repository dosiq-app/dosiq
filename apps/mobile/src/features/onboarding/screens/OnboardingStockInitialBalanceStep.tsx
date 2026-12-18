// OnboardingStockInitialBalanceStep — wrapper do "Estoque inicial" dentro do wizard (spec 044,
// F4b / T017, entrada 2/3).
//
// A preferência já está ON quando chega aqui (OnboardingStockStep gravou via
// chooseStockModeInOnboarding ANTES de navegar) — esta tela é coleta OPCIONAL de saldo, igual
// à web. Por isso ela conclui o onboarding (`finish()`) tanto no "Ativar estoque" quanto no
// "Cancelar": não existe passo seguinte, e cancelar aqui não desfaz a escolha do passo anterior.

import { useCallback } from 'react'
import { useRoute } from '@react-navigation/native'
import { useOnboarding } from '../OnboardingContext'
import StockInitialBalanceScreen from '@stock/screens/StockInitialBalanceScreen'
import { useTakenToday } from '@treatments/takenToday/takenTodayContext'

export default function OnboardingStockInitialBalanceStep() {
  const { finish, medicine } = useOnboarding()
  const { askTakenToday } = useTakenToday()
  const route = useRoute<any>()
  const protocol = route.params?.takenTodayProtocol ?? null

  const done = useCallback(async () => {
    if (protocol) await askTakenToday({ protocol, medicine, entryPoint: 'onboarding', newTreatment: true })
    return finish()
  }, [protocol, medicine, askTakenToday, finish])

  return <StockInitialBalanceScreen source="onboarding" onDone={done} />
}
