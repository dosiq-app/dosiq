import { useCallback } from 'react'
import { formatIntakeDose, penDeviceOf, strengthEntriesFor, type PenDevice } from '@dosiq/core'
import { useCmedStrengths, getCmedStrengthsSnapshot, type CmedStrengthsState } from '@shared/hooks/useCmedStrengths'

export interface MedicineWithRegistration {
  presentation?: string | null
  dosage_per_pill?: number | string | null
  dosage_unit?: string | null
  anvisa_registration?: string | null
}

/**
 * Dispositivo do injetável pelo registro no sidecar de forças (caneta de uso único, multidose ou frasco).
 * Sidecar indisponível, remédio sem registro ou fora do catálogo ⇒ `null`: a tela mostra a dose como sempre.
 */
function resolveWith(state: CmedStrengthsState, medicine: MedicineWithRegistration | null | undefined): PenDevice | null {
  if (state.status !== 'ready' || !state.strengths || !state.byRegistration) return null
  if (!medicine?.anvisa_registration || medicine.presentation !== 'injetavel') return null
  const entries = strengthEntriesFor(state.strengths, state.byRegistration, medicine.anvisa_registration)
  return penDeviceOf(
    { presentation: medicine.presentation, dosage_per_pill: medicine.dosage_per_pill ?? null, dosage_unit: medicine.dosage_unit ?? null },
    entries,
  )
}

/** Versão síncrona para funções puras de render; o componente que as usa assina com `usePenDeviceResolver`. */
export function resolvePenDevice(medicine: MedicineWithRegistration | null | undefined): PenDevice | null {
  return resolveWith(getCmedStrengthsSnapshot(), medicine)
}

export function usePenDeviceResolver(): (medicine: MedicineWithRegistration | null | undefined) => PenDevice | null {
  const strengths = useCmedStrengths()
  return useCallback((medicine) => resolveWith(strengths, medicine), [strengths])
}

/** Atalho de um remédio só. */
export function usePenDevice(medicine: MedicineWithRegistration | null | undefined): PenDevice | null {
  return usePenDeviceResolver()(medicine)
}

/**
 * `formatIntakeDose` das telas de dose: caneta do catálogo ⇒ sem "(≈ N mL)". Função pura; o componente
 * que a chama assina o sidecar com `usePenDeviceResolver()` para redesenhar quando ele carrega.
 */
export function formatScreenIntakeDose(
  qty: number | string,
  intakeUnit: string | null | undefined,
  medicine: (MedicineWithRegistration & Record<string, unknown>) | null | undefined,
): string {
  return formatIntakeDose(qty, intakeUnit, medicine as never, { device: resolvePenDevice(medicine) })
}

/** Assina o sidecar: carrega na primeira tela de dose e redesenha quando fica pronto. */
export function usePenDeviceSubscription(): void {
  useCmedStrengths()
}
