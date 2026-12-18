// Perguntas de cadastro (spec 135 B). Eventos só com escolha categórica (PO-SEC-135-1):
// molécula, dose e nome de remédio nunca saem do aparelho por aqui (CON-034 inv. 6).

import { normalizeText } from '@dosiq/core'
import { ENTRY_POINTS, SURFACES } from '@platform/analytics/analyticsEvents'

export type MoleculeChoice = 'tirzepatida' | 'semaglutida' | 'unknown'

const OFFERED_MOLECULES = ['tirzepatida', 'semaglutida']
const WEEKLY_MIN_INTERVAL_DAYS = 7

/** Cadência de uma vez por semana ou mais espaçada — a dos GLP-1 que o card oferece. */
function weeklyOrSparser(protocol: any): boolean {
  if (protocol?.frequency === 'semanal') return true
  return protocol?.frequency === 'intervalo_dias' && Number(protocol?.interval_days) >= WEEKLY_MIN_INTERVAL_DAYS
}

/**
 * Pergunta do princípio depois do "Não é": só injetável sem código de classe nem princípio informado E com
 * indício de que é uma das moléculas oferecidas — o candidato recusado é uma delas, ou a cadência é
 * semanal ou mais espaçada (nome que casou com remédio de outra classe, mas usado como GLP-1). Insulina
 * diária, por exemplo, não recebe opções que não são dela.
 */
export function asksMolecule(medicine: any, candidate: any, protocol: any): boolean {
  if (medicine?.presentation !== 'injetavel' || medicine?.therapeutic_class_code) return false
  // Princípio já informado (onboarding, form): a resposta existe — perguntar de novo contradiz a pessoa.
  if (String(medicine?.active_ingredient ?? '').trim()) return false
  const ingredient = normalizeText(String(candidate?.activeIngredient ?? ''))
  return OFFERED_MOLECULES.some((m) => ingredient.includes(m)) || weeklyOrSparser(protocol)
}

/** Unidade de massa que o card oferece: UI para concentração em UI/mL, senão mg. */
export function massUnitFor(medicine: any): 'mg' | 'UI' {
  return String(medicine?.dosage_unit ?? '').toLowerCase().startsWith('ui') ? 'UI' : 'mg'
}

export function doseUnitAnsweredProps(unitClass: 'mass' | 'count', treatmentId: string | null | undefined) {
  return { surface: SURFACES.MOBILE, unit_class: unitClass, ...(treatmentId ? { treatment_id: treatmentId } : {}) }
}

export function moleculeDeclaredProps(choice: MoleculeChoice) {
  return { surface: SURFACES.MOBILE, choice: choice === 'unknown' ? 'unknown' : 'declared' }
}

export function takenTodayAnsweredProps(answer: 'yes' | 'no', slotsCount: number, entryPoint: 'onboarding' | 'treatment_form') {
  return {
    surface: SURFACES.MOBILE,
    entry_point: entryPoint === 'onboarding' ? ENTRY_POINTS.ONBOARDING : ENTRY_POINTS.TREATMENT_FORM,
    answer,
    slots_count: slotsCount,
  }
}
