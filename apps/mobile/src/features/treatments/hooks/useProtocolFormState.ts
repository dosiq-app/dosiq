// useProtocolFormState.js — encapsula state do ProtocolFormScreen (Fase 2 T2.7).
//
// Centraliza:
// - form (useFormState com protocolCreateSchema)
// - sidecar UI: medicine, sheetOpen, pendingReopenSheet, plans, planField
// - load assíncrono de planos terapêuticos
// - prefill em modo EDIT (one-shot via guard `prefilled`)
//
// Retorna API plana consumida pelo screen; tudo memoizado/estável.

import { useCallback, useEffect, useRef, useState, startTransition } from 'react'
import { useFormState } from '@shared/hooks/useFormState'
import { protocolCreateSchema, setupDefaults } from '@dosiq/core'
import { useProtocol } from './useProtocols'
import { treatmentPlanService } from '../services/treatmentPlanService'

export function buildInitialValues({ todayIso, presetPlanId }) {
  return {
    medicine_id: '',
    name: '',
    dosage_per_intake: '',
    frequency: 'diário',
    // 085 C2: N da cadência `intervalo_dias`; null nas demais (CHECK de coerência).
    interval_days: null,
    weekdays: [],
    time_schedule: [],
    start_date: todayIso,
    end_date: null,
    notes: '',
    active: true,
    // 029 F6: os campos de titulação N1 saíram do form — as colunas foram dropadas de
    // `protocols`. O form nunca os editou de verdade (nasciam no default e iam ao insert
    // como `[]`/`0`/`estável`); a escada é `titrations` + `titration_steps`, criada pelo
    // fluxo próprio de titulação. Reintroduzi-los aqui volta a alimentar o payload do
    // repositório e quebra todo cadastro de tratamento (R-295).
    treatment_plan_id: presetPlanId || null,
    critical_alarm: false,
    // 100 B (FR-005): null = o campo segue a inferência (matriz da classe × frequência) até o
    // usuário tocar; o valor só vai ao banco no save (useProtocolFormSubmit → resolveTrackedMeasure).
    tracked_measure: null,
  }
}

/** Troca um horário da agenda pelo proposto (insight de rotina); nada é salvo aqui. */
export function applyTimeSwap(times: string[], swap?: { from?: unknown; to?: unknown } | null): string[] {
  if (!swap || typeof swap.from !== 'string' || typeof swap.to !== 'string') return times
  if (!times.includes(swap.from) || times.includes(swap.to)) return times
  return times.map((t) => (t === swap.from ? (swap.to as string) : t)).sort()
}

function buildPrefill(existing, todayIso, timeSwap = null) {
  return {
    medicine_id: existing.medicine_id ?? '',
    name: existing.name ?? '',
    dosage_per_intake: existing.dosage_per_intake ?? '',
    // Unidade de tomada (protocol) + densidade (medicine) DEVEM vir do DB (022/B2)
    // — sem isso a edição recai no default (mg p/ mg/ml) e troca a unidade salva.
    // Não-líquido salva intake_unit NULL; '' falharia o z.enum (gotas/ml/UI/mg)
    // gerando erro invisível (campo só renderiza p/ líquidos). Manter null.
    intake_unit: existing.intake_unit ?? null,
    units_per_ml: existing.medicine?.units_per_ml ?? '',
    frequency: existing.frequency ?? 'diário',
    interval_days: existing.interval_days ?? null,
    weekdays: Array.isArray(existing.weekdays) ? existing.weekdays : [],
    time_schedule: applyTimeSwap(Array.isArray(existing.time_schedule) ? existing.time_schedule : [], timeSwap),
    start_date: existing.start_date ?? todayIso,
    end_date: existing.end_date ?? null,
    notes: existing.notes ?? '',
    active: existing.active ?? true,
    // 029 F6: idem `buildInitial` — sem colunas N1, sem prefill de titulação. A edição de
    // um tratamento não toca a escada; ela tem tela própria.
    treatment_plan_id: existing.treatment_plan_id ?? null,
    critical_alarm: existing.critical_alarm ?? false,
    // Legado (NULL) abre seguindo a inferência; escolha gravada (inclusive 'nenhum') fica (INV-1).
    tracked_measure: existing.tracked_measure ?? null,
  }
}

export function useProtocolFormState({ editId, todayIso, presetPlanId, timeSwap = null }) {
  // States (R-010 — States → Memos → Effects → Handlers)
  const form = useFormState(protocolCreateSchema, {
    initialValues: buildInitialValues({ todayIso, presetPlanId }),
  })

  const [medicine, setMedicine] = useState(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [pendingReopenSheet, setPendingReopenSheet] = useState(false)
  const [plans, setPlans] = useState([])
  const [planField, setPlanField] = useState(() => ({
    mode: 'select',
    planId: presetPlanId || null,
    inline: null,
  }))
  const [prefilled, setPrefilled] = useState(false)

  // 125 T015: a dose que o default da forma pôs (para não sobrescrever a digitada).
  const autoDose = useRef<string | null>(null)
  const { data: existing, loading: existingLoading, error: existingError } = useProtocol(editId)

  // Effects — load planos
  useEffect(() => {
    let cancelled = false
    treatmentPlanService
      .getAll()
      .then((list) => {
        if (!cancelled) startTransition(() => setPlans(Array.isArray(list) ? list : []))
      })
      .catch(() => {
        if (!cancelled) startTransition(() => setPlans([]))
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Effects — prefill EDIT (one-shot via guard, startTransition para evitar
  // cascading renders flag do react-hooks/set-state-in-effect).
  useEffect(() => {
    if (!editId || prefilled || !existing) return
    const prefill = buildPrefill(existing, todayIso, timeSwap)
    startTransition(() => {
      form.reset(prefill)
      if (existing.medicine) setMedicine(existing.medicine)
      setPlanField({
        mode: 'select',
        planId: existing.treatment_plan_id ?? null,
        inline: null,
      })
      setPrefilled(true)
    })
  }, [editId, prefilled, existing, todayIso, form, timeSwap])

  // Handlers — wrappers para o screen
  // 125 (AC3.1/T015): na criação, a dose nasce pela forma — '1' só onde a dose é contagem
  // (comprimido/cápsula; caneta por aplicação); mg/mL/UI nasce vazia. Só troca a dose que o próprio
  // default pôs (nunca a digitada).
  // Emenda PO smoke iOS 19/11: a dose digitada só sobrevive à troca se a forma E a unidade forem as
  // mesmas (outra marca do mesmo tratamento). Forma/unidade diferente ⇒ o número muda de sentido
  // ("15" mL viraria 15 comprimidos) ⇒ volta ao default da nova forma.
  const selectMedicine = useCallback(
    (med) => {
      const prev = medicine
      setMedicine(med)
      const current = String(form.values.dosage_per_intake ?? '')
      const untouched = current === '' || current === autoDose.current
      const sameKind = !!prev && prev.presentation === med?.presentation && prev.dosage_unit === med?.dosage_unit
      // 125 1c (AC7.2): o nome desce para "Mais opções" e nasce com o nome do remédio. Só troca o nome
      // que o próprio default pôs (vazio ou igual ao do remédio anterior) — nunca o digitado.
      const currentName = String(form.values.name ?? '').trim()
      const nameIsDefault = currentName === '' || currentName === String(prev?.name ?? '').trim()
      const name = nameIsDefault && med?.name ? med.name : form.values.name
      // Vale também na edição (smoke iOS 19/11): trocar o remédio por outra forma/unidade num tratamento
      // salvo carregava "15" (gotas) para o comprimido. Mesma forma+unidade ⇒ edição mantém a dose salva.
      if (sameKind && (editId || !untouched)) {
        form.setValues({ ...form.values, medicine_id: med.id, name })
        return
      }
      const dose = setupDefaults(med?.presentation, med?.dosage_unit).defaultDose
      autoDose.current = dose
      // A unidade da tomada e a densidade são da forma anterior: herdá-las gravava comprimido com
      // `intake_unit='gotas'` (smoke iOS 19/11). Zera; o efeito do form repõe o default do líquido.
      form.setValues({ ...form.values, medicine_id: med.id, name, dosage_per_intake: dose, intake_unit: null, units_per_ml: '' })
    },
    [form, editId, medicine]
  )

  const changePlanField = useCallback(
    (next) => {
      setPlanField(next)
      form.handleChange('treatment_plan_id', next.mode === 'select' ? next.planId : null)
    },
    [form]
  )

  return {
    form,
    medicine,
    selectMedicine,
    sheetOpen,
    setSheetOpen,
    pendingReopenSheet,
    setPendingReopenSheet,
    plans,
    planField,
    changePlanField,
    // 065 PR B: linha salva antes da edição — base do diff de `change_kind` (treatment_edited).
    existing: editId ? existing ?? null : null,
    existingLoading: !!editId && existingLoading && !prefilled,
    existingError: !!editId && !!existingError ? existingError : null,
  }
}
