// useFormChangeReview — fila "A dose de {tratamento} pode ter mudado" depois de salvar a edição de um
// remédio (spec 125 1c, AC7.5 · AC7.10). Um tratamento por vez; "Revisar" abre o form do tratamento e,
// ao voltar, mostra o próximo; "Agora não" segue sem mudar nada (INV-2). "Usar {dose}" (só quando o core
// confirma a conversão) grava a dose do tratamento por toque e segue para o próximo.
//
// Ao terminar a fila, volta a quem abriu a edição (goBack). O form do tratamento não abre a edição do
// remédio (smoke 1c: remédio errado = "Trocar").

import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect, useIsFocused } from '@react-navigation/native'
import { strengthEntriesFor } from '@dosiq/core'
import { ROUTES } from '@navigation/routes'
import { useCmedStrengths } from '@shared/hooks/useCmedStrengths'
import { useMutation } from '@shared/hooks/useMutation'
import { PROTOCOL_UPDATE_INVALIDATE_KEYS } from '@treatments/hooks/useProtocolMutation'
import { protocolService } from '@treatments/services/protocolService'
import { resyncAlarmsAndWait } from '@platform/alarms/alarmResyncBus'
import { SURFACES } from '@platform/analytics/analyticsEvents'
import { reviewQueue, type FormChangeReviewItem } from '@medications/utils/formChangeReview'

/** A conversão só vale sem escada: o detalhe traz `titration_steps`; falhar ao ler ⇒ sem conversão. */
async function withoutTitration(item: FormChangeReviewItem): Promise<FormChangeReviewItem> {
  if (!item.conversion) return item
  try {
    const detail = await protocolService.getById(item.protocol.id)
    const steps = detail?.titration_steps
    return Array.isArray(steps) && steps.length === 0 ? item : { ...item, conversion: null }
  } catch {
    return { ...item, conversion: null }
  }
}

interface Options {
  navigation: any
  before: any
}

export function useFormChangeReview({ navigation, before }: Options) {
  // States
  const [items, setItems] = useState<FormChangeReviewItem[]>([])
  // Foi revisar e ainda não voltou.
  const awaitingReturn = useRef(false)
  // RC6 #968: a fila restante via ref — com `items` nas deps, o `setItems(rest)` do "Revisar" recriava o
  // callback do foco ainda com a tela focada (antes do push tirar o foco) e o último item fechava o form
  // recém-aberto (finish → goBack).
  const remaining = useRef(0)
  const isFocused = useIsFocused()
  const strengths = useCmedStrengths({ enabled: !!before?.id })
  // Mesmos snapshots da edição do tratamento (R-236); o erro fica na folha (sem toast fora do provider).
  const conversion = useMutation({ invalidateKeys: PROTOCOL_UPDATE_INVALIDATE_KEYS })
  const applying = conversion.isLoading
  // Erro preso ao tratamento que falhou: o próximo da fila nasce sem a mensagem.
  const [failedId, setFailedId] = useState<string | null>(null)

  // Handlers
  const finish = useCallback(() => navigation.goBack(), [navigation])

  /**
   * Depois do `update` com sucesso. Ler os tratamentos é best-effort: falhar não desfaz o save — sai
   * como antes (INV-1).
   */
  const afterUpdate = useCallback(
    async (after: any) => {
      let protocols: any[] = []
      try {
        protocols = (await protocolService.getByMedicineId(before.id)) ?? []
      } catch {
        protocols = []
      }
      const registration = after?.anvisa_registration ?? before?.anvisa_registration
      const entries =
        registration && strengths.status === 'ready' && strengths.strengths && strengths.byRegistration
          ? strengthEntriesFor(strengths.strengths, strengths.byRegistration, registration)
          : []
      const queue = await Promise.all(reviewQueue({ before, after, protocols, entries }).map(withoutTitration))
      if (queue.length === 0) finish()
      else setItems(queue)
    },
    [before, finish, strengths],
  )

  const review = useCallback(() => {
    const [current, ...rest] = items
    if (!current || applying) return
    awaitingReturn.current = true
    setItems(rest)
    navigation.push(ROUTES.PROTOCOL_FORM, { id: current.protocol.id })
  }, [items, navigation, applying])

  const skip = useCallback(() => {
    if (applying) return
    const rest = items.slice(1)
    setItems(rest)
    if (rest.length === 0) finish()
  }, [items, finish, applying])

  // Toque em "Usar {dose}": única escrita da folha. Falhou ⇒ a fila fica onde está e a folha mostra o erro.
  const applyConversion = useCallback(async () => {
    const current = items[0]
    if (!current?.conversion || applying) return
    const saved = await conversion.mutate(async () => {
      const result = await protocolService.update(
        current.protocol.id,
        { dosage_per_intake: current.conversion!.dose, intake_unit: current.conversion!.intakeUnit },
        { surface: SURFACES.MOBILE, previous: current.protocol },
      )
      await resyncAlarmsAndWait()
      return result ?? true
    })
    if (saved === undefined) {
      setFailedId(current.protocol.id)
      return
    }
    setFailedId(null)
    const rest = items.slice(1)
    setItems(rest)
    if (rest.length === 0) finish()
  }, [items, applying, conversion, finish])

  useEffect(() => {
    remaining.current = items.length
  }, [items])

  // Voltou de revisar o último da fila ⇒ termina a edição.
  useFocusEffect(
    useCallback(() => {
      if (!awaitingReturn.current) return
      awaitingReturn.current = false
      if (remaining.current === 0) finish()
    }, [finish]),
  )

  // Só com a tela em foco — nunca por cima do form do tratamento aberto pelo "Revisar".
  return { current: isFocused ? (items[0] ?? null) : null, afterUpdate, review, skip, applyConversion, applying, applyError: !!items[0] && failedId === items[0].protocol.id }
}
