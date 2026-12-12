import { DOSAGE_UNIT_LABELS, setupDefaults, type InjectableUse } from '@dosiq/core'

/**
 * Unidades da dosagem oferecidas pela forma (spec 125, FR-021). Sem uso do injetável, a atual entra se
 * estiver fora (remédio antigo não perde o valor); com uso respondido, só as do modo.
 */
export function strengthUnitOptions(presentation: string | null | undefined, current?: string | null, use?: InjectableUse | null) {
  const units = [...setupDefaults(presentation, null, { injectableUse: use ?? null }).strengthUnits]
  if (!use && current && !units.includes(current)) units.push(current)
  return units.map((value) => ({ value, label: (DOSAGE_UNIT_LABELS as Record<string, string>)[value] ?? value }))
}
