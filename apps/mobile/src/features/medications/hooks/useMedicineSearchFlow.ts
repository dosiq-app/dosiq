// useMedicineSearchFlow — miolo da busca 2C (spec 066 Slice C): passo 1 = nome na base ANVISA; ao tocar
// um nome com mais de uma concentração na CMED, passo 2 = `CmedPresentationStep`. Uma escolha só pula o
// passo 2. Sem índice (offline, falha, versão) ou nome sem embalagem: devolve só o item (INV-3).
//
// Extraído do `MedicineAnvisaSheet` na Slice E: o sheet (cadastro completo) e a tela de busca do
// onboarding usam o MESMO fluxo, cada um com o seu layout (reuso obrigatório, nunca cópia).
// O índice só carrega DEPOIS do 1º toque num nome (C-C5: carregar ao abrir travava a digitação no
// LG K8) e sai da memória quando `active` desliga (FR-023).
// onSelect recebe { anvisaItem, cmedDraft? }. Eventos: TRACKING_PLAN §5.3 (sem nome/texto, R-042).

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  rowsForAnvisaItem,
  groupByConcentration,
  dialDosesForChoice,
  countConcentrationChoices,
  medicineDraftFromRow,
  diffCatalogBox,
  describeBoxChange,
  type CmedIndex,
  type CmedMedicineDraft,
  type PickerConcentration,
} from '@dosiq/core'
import { useMedicineDatabase, MIN_SEARCH_CHARS } from '@shared/hooks/useMedicineDatabase'
import { useCmedIndex } from '@shared/hooks/useCmedIndex'
import { indexLoadedPayload } from '@medications/utils/indexLoadedPayload'
import { logEvent } from '@platform/analytics/productAnalytics'
import { EVENTS, SURFACES } from '@platform/analytics/analyticsEvents'
import { selectionTap } from '@shared/utils/haptics'

export interface AnvisaSheetSelection {
  anvisaItem: any
  cmedDraft?: CmedMedicineDraft
}

/** Índice da concentração que contém a linha escolhida (ela ou um dos laboratórios); fora ⇒ null. */
export function presentationPosition(options: ReadonlyArray<{ rowIdx: number; laboratories?: ReadonlyArray<{ rowIdx: number }> }>, rowIdx: number): number | null {
  const i = options.findIndex((o) => o.rowIdx === rowIdx || (o.laboratories ?? []).some((l) => l.rowIdx === rowIdx))
  return i >= 0 ? i : null
}

type PresentationOutcome = 'single' | 'picked' | 'not_listed' | 'back' | 'unavailable'

function optionsForItem(index: CmedIndex | null, item: any): PickerConcentration[] {
  if (!index || !item) return []
  const rows = rowsForAnvisaItem(index, item)
  return rows.length > 0 ? groupByConcentration(index, rows) : []
}

// 125 1b (smoke 19/11): a escolha é da CONCENTRAÇÃO, que junta canetas diferentes — os atalhos de dose são a
// união do que as embalagens dela marcam (Ozempic 1,5 + 3 mL ⇒ 0,25 · 0,5 · 1 mg).
function withDialDoses(draft: CmedMedicineDraft, index: CmedIndex, item: any, row: any): CmedMedicineDraft {
  const rows = rowsForAnvisaItem(index, item).map((i) => index.rows[i]).filter(Boolean)
  return { ...draft, dialDoses: dialDosesForChoice(rows, row) }
}

// Única escolha possível (1 concentração sem 2º nível de laboratório) ⇒ a linha dela.
function singleChoiceRow(options: PickerConcentration[]): number | undefined {
  return countConcentrationChoices(options) === 1 ? options[0].rowIdx : undefined
}

/**
 * 125 2a (AC8.2 · RC3 E-R5-1): vínculo de um remédio já salvo. Com ele, a caixa escolhida mostra o que
 * muda (antes → depois, estoque) e só o [Usar …] devolve a escolha; concentração única só pula o passo 2
 * quando nada muda. Opt-in: sem ele, o fluxo é o de sempre (form, onboarding, scanner, seletor).
 */
export interface LinkTarget {
  medicine: any
  stockQty?: number | null
}

/** Conferência de uma caixa: linhas antes → depois + linha de estoque. */
export interface LinkConfirmView {
  lines: string[]
  stockLine: string | null
}

interface SearchFlowOptions {
  /** Busca visível (sheet aberto / tela montada). Desligar solta o índice da memória (FR-023). */
  active: boolean
  onSelect?: (selection: AnvisaSheetSelection) => void
  linkTarget?: LinkTarget | null
}

export function useMedicineSearchFlow({ active, onSelect, linkTarget = null }: SearchFlowOptions) {
  // States (R-010 — States → Memos → Effects → Handlers)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<any>(null)
  const [needIndex, setNeedIndex] = useState(false)
  // Toque duplo num resultado (C-C9, LG): o 2º toque chega antes do re-render e duplicava a escolha.
  const selectingRef = useRef(false)
  const { search, isReady } = useMedicineDatabase()
  const cmed = useCmedIndex({
    enabled: active && needIndex,
    onLoaded: (info) => logEvent(EVENTS.MEDICINE_INDEX_LOADED, { surface: SURFACES.MOBILE, ...indexLoadedPayload(info) }),
  })

  // Memos
  const pickedOptions = useMemo(() => optionsForItem(cmed.index, picked), [cmed.index, picked])

  // 125 2a: a conferência de uma linha (null = nada muda, ou fora do vínculo). Regra no core (INV-6).
  const confirmFor = useMemo(() => {
    if (!linkTarget || !cmed.index) return null
    const index = cmed.index
    return (rowIdx: number): LinkConfirmView | null => {
      const row = index.rows[rowIdx]
      if (!row) return null
      const { changes, stockLine } = diffCatalogBox(linkTarget.medicine, medicineDraftFromRow(row), linkTarget.stockQty ?? null)
      return changes.length > 0 ? { lines: describeBoxChange(changes), stockLine } : null
    }
  }, [linkTarget, cmed.index])
  // Escolha única só pula o passo 2 quando não há o que conferir.
  const autoPick = (options: PickerConcentration[]) => {
    const single = singleChoiceRow(options)
    return single !== undefined && !confirmFor?.(single) ? single : undefined
  }

  const trimmed = query.trim()
  const results = useMemo(() => {
    if (!isReady || trimmed.length < MIN_SEARCH_CHARS) return []
    return search(trimmed, 40)
  }, [search, trimmed, isReady])

  const hint = useMemo(() => {
    if (trimmed.length < MIN_SEARCH_CHARS) return `Digite ao menos ${MIN_SEARCH_CHARS} letras`
    if (results.length === 0) return 'Nenhum resultado'
    return results.length === 1 ? '1 resultado' : `${results.length} resultados`
  }, [trimmed, results.length])

  // Effects
  // Nome tocado antes do índice ficar pronto: decide quando ele chega.
  useEffect(() => {
    if (!picked || cmed.status === 'idle' || cmed.status === 'preparing') return
    if (cmed.status !== 'ready' || pickedOptions.length === 0) finish(picked, 'unavailable')
    else {
      const single = autoPick(pickedOptions)
      if (single !== undefined) finish(picked, 'single', single)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, cmed.status, pickedOptions])

  // Handlers
  function finish(item, outcome: PresentationOutcome, rowIdx?: number) {
    const row = rowIdx !== undefined ? cmed.index?.rows[rowIdx] : undefined
    if (outcome === 'unavailable' && cmed.status === 'ready') {
      // SSOT CMED (2026-10-12): nome sem embalagem não deveria existir — rastro p/ investigar.
      console.warn('[useMedicineSearchFlow] item sem embalagem CMED:', item?.name)
    }
    const draft = row && cmed.index ? withDialDoses(medicineDraftFromRow(row), cmed.index, item, row) : undefined
    const options = optionsForItem(cmed.index, item)
    // Posição 0-based da concentração escolhida na lista e o tamanho dela — nunca a força (dado de dose, CON-034).
    const position = outcome === 'picked' && rowIdx !== undefined ? presentationPosition(options, rowIdx) : null
    logEvent(EVENTS.MEDICINE_PRESENTATION_SELECTED, {
      surface: SURFACES.MOBILE,
      outcome,
      presentation_count: countConcentrationChoices(options),
      dose_ambiguous: draft?.doseAmbiguous ?? false,
      ...(position !== null ? { position, list_size: options.length } : {}),
    })
    onSelect?.(draft ? { anvisaItem: item, cmedDraft: draft } : { anvisaItem: item })
    selectingRef.current = false
    setPicked(null)
    setQuery('')
  }

  // Volta ao estado inicial (fechar o sheet / sair da tela): solta o índice.
  function reset() {
    setQuery('')
    selectingRef.current = false
    setPicked(null)
    setNeedIndex(false)
  }

  // "‹" e voltar do Android no passo 2: volta ao passo 1 (C-C9).
  function handleBack() {
    logEvent(EVENTS.MEDICINE_PRESENTATION_SELECTED, {
      surface: SURFACES.MOBILE,
      outcome: 'back',
      presentation_count: countConcentrationChoices(pickedOptions),
      dose_ambiguous: false,
    })
    selectingRef.current = false
    setPicked(null)
  }

  function handleSelect(item, index: number) {
    if (selectingRef.current) return
    selectingRef.current = true
    selectionTap()
    logEvent(EVENTS.MEDICINE_SEARCH_RESULT_SELECTED, {
      surface: SURFACES.MOBILE,
      result_rank: index + 1,
      query_length: trimmed.length,
      item_kind: item.laboratory ? 'brand' : 'substance',
    })
    setNeedIndex(true)
    if (cmed.status === 'ready') {
      const options = optionsForItem(cmed.index, item)
      if (options.length === 0) return finish(item, 'unavailable')
      const single = autoPick(options)
      if (single !== undefined) return finish(item, 'single', single)
    }
    setPicked(item)
  }

  // Props do passo 2 prontos para o `CmedPresentationStep`.
  // `presentationKey` remonta o passo quando o índice chega: o atalho "concentração única ⇒
  // laboratório" é do 1º render.
  const presentationKey = cmed.status === 'ready' ? 'ready' : 'preparing'
  const presentationStep = picked
    ? {
        title: picked.name,
        options: pickedOptions,
        preparing: cmed.status === 'idle' || cmed.status === 'preparing',
        onPick: (rowIdx: number) => finish(picked, 'picked', rowIdx),
        confirmFor,
        onSkip: () => finish(picked, 'not_listed'),
        onBack: handleBack,
      }
    : null

  return { query, setQuery, trimmed, results, hint, picked, presentationStep, presentationKey, handleSelect, handleBack, reset }
}
