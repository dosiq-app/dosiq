// formChangeReview — fila da folha "A dose de {tratamento} pode ter mudado" (spec 125, AC7.5 · AC7.10).
//
// Depois de salvar a edição de um remédio, cada tratamento ATIVO dele entra na fila quando:
//   - a unidade de contagem da dose mudou (comprimido → injetável: a dose salva muda de sentido), ou
//   - a unidade da força trocou de classe (mg ↔ mg/mL, UI ↔ mg/mL: o mesmo efeito da forma), ou
//   - a dose salva passou a ter um aviso que não tinha antes (ex.: a concentração caiu e a dose agora
//     passa da caneta). Aviso que já existia não reabre nada — editar só o nome não incomoda.
// Nada muda na dose daqui (INV-2): a fila só aponta o que revisar. A única exceção é a conversão do
// core (`convertCountDoseOnFormChange`), oferecida como botão e gravada só pelo toque da pessoa. Avisos pela regra única do core
// (`doseWarnings` → `checkDosePlausibility`), nunca cópia (AC7.10).

import { PRESENTATION_LABELS, formatNumberPtBR, doseCountChanged, strengthClassChanged, convertCountDoseOnFormChange } from '@dosiq/core'
import type { DosePlausibilityWarning, StrengthEntry } from '@dosiq/core'
import { doseWarnings } from '@treatments/utils/dosePlausibility'

export interface FormChangeReviewItem {
  protocol: any
  formChanged: boolean
  fromLabel: string
  toLabel: string
  warnings: DosePlausibilityWarning[]
  /** Dose em massa equivalente; null fora das 4 condições. Escada ainda não conferida aqui. */
  conversion: { dose: number; intakeUnit: 'mg' | 'UI' } | null
}

const NO_FORM = 'sem forma informada'

/** Rótulo da forma em minúsculas para a frase da folha ("de comprimido para injetável"). */
export function presentationLabel(presentation: unknown): string {
  const label = (PRESENTATION_LABELS as Record<string, string>)[String(presentation ?? '')]
  return label ? label.toLowerCase() : NO_FORM
}

/** A unidade de contagem da dose mudou ou a força trocou de classe (mg ↔ mg/mL): a dose salva muda de sentido. */
function meaningChanged(before: any, after: any): boolean {
  if (doseCountChanged(before, after)) return true
  return strengthClassChanged(before?.dosage_unit, after?.dosage_unit)
}

function hasTitrationSteps(protocol: any): boolean {
  return Array.isArray(protocol?.titration_steps) && protocol.titration_steps.length > 0
}

function warningsFor(medicine: any, protocol: any): DosePlausibilityWarning[] {
  const dose = protocol?.dosage_per_intake
  if (dose === null || dose === undefined || String(dose).trim() === '' || Number(dose) <= 0) return []
  return doseWarnings(medicine, dose, protocol?.intake_unit ?? null)
}

/**
 * @param before remédio como estava salvo (route param do form)
 * @param after  remédio como foi salvo (payload normalizado — mesma forma do banco)
 * @param protocols tratamentos do remédio (`protocolService.getByMedicineId`); inativos ficam fora
 */
export function reviewQueue({
  before,
  after,
  protocols,
  entries = [],
}: {
  before: any
  after: any
  protocols: any[] | null | undefined
  /** Entradas do sidecar do registro do remédio salvo (dose única confirmada pelo catálogo). */
  entries?: ReadonlyArray<StrengthEntry> | null
}): FormChangeReviewItem[] {
  if (!Array.isArray(protocols) || protocols.length === 0) return []
  const formChanged = meaningChanged(before, after)
  const fromLabel = presentationLabel(before?.presentation)
  const toLabel = presentationLabel(after?.presentation)
  const items: FormChangeReviewItem[] = []
  for (const protocol of protocols) {
    if (!protocol || protocol.active === false) continue
    const previous = new Set(warningsFor(before, protocol).map((w) => w.kind))
    const warnings = warningsFor(after, protocol)
    const newWarning = warnings.some((w) => !previous.has(w.kind))
    if (!formChanged && !newWarning) continue
    const conversion = convertCountDoseOnFormChange({ before, after, protocol, entries, hasTitration: hasTitrationSteps(protocol) })
    items.push({ protocol, formChanged, fromLabel, toLabel, warnings, conversion })
  }
  return items
}

/** Texto da folha (hi-fi R-4 · AC7.5). */
export function formChangeBody(item: FormChangeReviewItem): string {
  const lead = item.formChanged && item.fromLabel !== item.toLabel
    ? `A forma passou de ${item.fromLabel} para ${item.toLabel}.`
    : 'A dosagem do remédio mudou.'
  return `${lead} Revise a dose do tratamento antes do próximo lembrete.`
}

/** Rótulo do botão da conversão: "Usar 2,5 mg". */
export function conversionLabel(item: FormChangeReviewItem): string | null {
  if (!item.conversion) return null
  return `Usar ${formatNumberPtBR(item.conversion.dose)} ${item.conversion.intakeUnit}`
}
