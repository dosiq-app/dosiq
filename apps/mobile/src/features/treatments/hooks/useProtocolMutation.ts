// useProtocolMutation.js — wrappers create/update/toggleActive sobre useMutation
//
// Encapsula:
// - Toast feedback (success/error)
// - Cache invalidation (matrix R-236 — ver bloco por método abaixo)
// - Navegação opcional pós-sucesso
//
// Uso:
//   const { create, update, toggleActive, isLoading } = useProtocolMutation()
//   create(values, { goBack: true })
//
// ────────────────────────────────────────────────────────────────────────────
// CACHE INVALIDATION MATRIX (R-236) — todo mutation deve listar TODOS
// snapshots afetados. Esquecer um cache adjacente = bug latente (D11 Fase 2.5).
// ────────────────────────────────────────────────────────────────────────────

import { useCallback } from 'react'
import { getNextOccurrence, describeNextOccurrence, getNow } from '@dosiq/core'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useNavigation } from '@react-navigation/native'
import { useMutation } from '@shared/hooks/useMutation'
import { SURFACES, ENTRY_POINTS } from '@platform/analytics/analyticsEvents'
import { useToast } from '@shared/components/feedback/Toast'
import { resyncAlarmsAndWait } from '@platform/alarms/alarmResyncBus'
import { protocolService } from '../services/protocolService'
import { getScheduleTimezoneNow } from '@shared/timezone'

const PROTOCOLS_CACHE_KEY = '@dosiq/protocols-snapshot'
const TREATMENTS_CACHE_KEY = '@dosiq/treatments-snapshot'
const TODAY_CACHE_KEY = '@dosiq/today-snapshot'
const STOCK_CACHE_KEY = '@dosiq/stock-snapshot'

/** Snapshots que uma edição de tratamento invalida (R-236) — reusado por quem grava fora deste hook. */
export const PROTOCOL_UPDATE_INVALIDATE_KEYS = [PROTOCOLS_CACHE_KEY, TREATMENTS_CACHE_KEY, TODAY_CACHE_KEY, STOCK_CACHE_KEY]

// 085 (FR-008a): retomar diz QUANDO é a próxima dose. Em dias alternados a âncora é o início do
// tratamento (D-1), então retomar num dia sem dose deixaria o app calado — a cópia paga esse custo.
function resumeMessage(protocol) {
  const next = getNextOccurrence(protocol, getNow(getScheduleTimezoneNow()))
  return next ? `Tratamento ativo · próxima dose ${describeNextOccurrence(next, getNow(getScheduleTimezoneNow()))}` : 'Tratamento ativo'
}


/**
 * 128 C-8 (smoke g06/POCO 2026-11-26): grava e REAGENDA os alarmes antes de devolver — o toast de
 * sucesso só sai depois. Com o toast antes do resync, a pessoa minimizava e travava o celular, o
 * Android parava o JS e a dose recém-editada ficava sem alarme. FR-006: horários, dose, pausa.
 */
async function saveThenResync<T>(save: () => Promise<T>): Promise<T> {
  const result = await save()
  await resyncAlarmsAndWait()
  return result
}

export function useProtocolMutation() {
  // States (R-010 — States → Memos → Effects → Handlers)
  const navigation = useNavigation()
  const { show } = useToast()

  /**
   * create — cria tratamento (protocol) novo.
   * Caches invalidados:
   *   - @dosiq/protocols-snapshot (detail/useProtocol)
   *   - @dosiq/treatments-snapshot (listagem/useTreatments — contagem +
   *     grouping precisam refletir o novo item)
   *   - @dosiq/today-snapshot (dashboard pode mostrar nova dose hoje)
   *   - @dosiq/stock-snapshot (consumo diário aumenta → daysRemaining recalcula)
   */
  const mutationCreate = useMutation({
    invalidateKeys: [
      PROTOCOLS_CACHE_KEY,
      TREATMENTS_CACHE_KEY,
      TODAY_CACHE_KEY,
      STOCK_CACHE_KEY,
    ],
    onSuccess: () => {
      show('Tratamento criado', { variant: 'success' })
    },
    onError: (err: any) => show(err?.message ?? 'Erro ao criar tratamento', { variant: 'error' }),
  })

  /**
   * update — edita tratamento (dose, horários, período, etc).
   * Caches invalidados:
   *   - @dosiq/protocols-snapshot
   *   - @dosiq/treatments-snapshot (listagem mostra dose/freq)
   *   - @dosiq/today-snapshot (horários podem ter mudado)
   *   - @dosiq/stock-snapshot (mudança em dosage_per_intake ou time_schedule
   *     altera consumo diário → daysRemaining recalcula)
   */
  const mutationUpdate = useMutation({
    invalidateKeys: PROTOCOL_UPDATE_INVALIDATE_KEYS,
    onSuccess: () => {
      show('Tratamento atualizado', { variant: 'success' })
    },
    onError: (err: any) => show(err?.message ?? 'Erro ao atualizar tratamento', { variant: 'error' }),
  })

  const create = useCallback(
    async (payload, { goBack = false, measureSource = null, doseSource = null, dosePlausible = null } = {}) => {
      const result = await mutationCreate.mutate(() =>
        saveThenResync(() =>
          protocolService.create(payload, { surface: SURFACES.MOBILE, entryPoint: ENTRY_POINTS.TREATMENT_FORM, measureSource, doseSource, dosePlausible })
        )
      )
      if (result && goBack) navigation.goBack()
      return result
    },
    [mutationCreate, navigation]
  )

  const update = useCallback(
    async (id, payload, { goBack = false, previous = null, measureSource = null } = {}) => {
      const result = await mutationUpdate.mutate(() =>
        saveThenResync(() => protocolService.update(id, payload, { surface: SURFACES.MOBILE, previous, measureSource }))
      )
      if (result && goBack) navigation.goBack()
      return result
    },
    [mutationUpdate, navigation]
  )

  /**
   * toggleActive — alterna flag `active` do tratamento (pausar/retomar).
   * Caches invalidados:
   *   - @dosiq/protocols-snapshot (detail)
   *   - @dosiq/treatments-snapshot (listagem — tab Ativos↔Pausados)
   *   - @dosiq/today-snapshot (pause = some da agenda do dia)
   *   - @dosiq/stock-snapshot (pause = consumo daily cai → daysRemaining sobe)
   *
   * Não usa wrapper useMutation pq toggleActive é direto (sem optimistic
   * via useMutation; UI faz override local em ProtocolDetailScreen).
   */
  const toggleActive = useCallback(
    async (id, nextValue) => {
      try {
        const result = await protocolService.update(id, { active: nextValue }, { surface: SURFACES.MOBILE })
        // multiRemove = 1 chamada à ponte nativa (vs N concorrentes) — atômico.
        await AsyncStorage.multiRemove([
          PROTOCOLS_CACHE_KEY,
          TREATMENTS_CACHE_KEY,
          TODAY_CACHE_KEY,
          STOCK_CACHE_KEY,
        ]).catch(() => {})
        await resyncAlarmsAndWait() // FR-006 + 128 C-8: alarmes prontos antes do toast
        show(nextValue ? resumeMessage(result) : 'Tratamento pausado', { variant: 'success' })
        return result
      } catch (err) {
        show(err?.message ?? 'Erro ao alterar status do tratamento', { variant: 'error' })
        throw err
      }
    },
    [show]
  )

  return {
    create,
    update,
    toggleActive,
    isLoading: mutationCreate.isLoading || mutationUpdate.isLoading,
    error: mutationCreate.error ?? mutationUpdate.error ?? null,
  }
}
