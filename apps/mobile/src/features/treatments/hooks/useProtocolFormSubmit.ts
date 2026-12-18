// useProtocolFormSubmit.js — handler de submit do ProtocolFormScreen.
//
// Encapsula:
// - Coerce de dose (string "0,5" / "0.5" / intermediário) → number
// - Validate Zod com refinements cross-campo (AP-156)
// - Plano inline: cria via treatmentPlanService.create ANTES do tratamento
// - Roteamento create vs update por presença de editId

import { doseWarnings } from '@treatments/utils/dosePlausibility'
import { useCallback, useState } from 'react'
import { treatmentPlanService } from '../services/treatmentPlanService'
import { medicineService } from '@medications/services/medicineService'
import { SURFACES, PERMISSION_ENTRY_POINTS } from '@platform/analytics/analyticsEvents'
import { offerPushPrimer } from '@platform/notifications/offerPushPrimer'
import { usePushPrimer, type OpenPushPrimerArgs } from '@platform/notifications/pushPrimerContext'
import { nextDoseReminder } from '@dashboard/utils/nextDoseReminder'
import { getNow } from '@dosiq/core'
import { resolveTrackedMeasure } from '../utils/trackedMeasureField'
import { getScheduleTimezoneNow } from '@shared/timezone'
import { useTakenToday } from '@treatments/takenToday/takenTodayContext'
import { scheduleChanged } from '@treatments/takenToday/scheduleChanged'

// Densidade (units_per_ml) é física do medicamento, capturada no tratamento quando
// a dose é em gotas/UI (022 Fase C). Persiste no medicamento (RPC lê de lá; fallback 20).
async function persistDensity(form) {
  const { medicine_id, intake_unit, units_per_ml } = form.values
  if (!medicine_id || !intake_unit || intake_unit === 'ml' || !units_per_ml) return
  try {
    await medicineService.update(medicine_id, { units_per_ml: Number(String(units_per_ml).replace(',', '.')) }, { surface: SURFACES.MOBILE })
  } catch {
    // Não bloqueia o tratamento; RPC usa fallback 20 se densidade não gravar.
  }
}

// 120 US2 / D-4 / D-6: preparo do tratamento recém-salvo — prévia do push da próxima dose dele.
function buildFormPrimerArgs(payload, medicine): OpenPushPrimerArgs {
  const reminder = nextDoseReminder([{ ...payload, active: payload?.active ?? true, medicine }], getNow(getScheduleTimezoneNow()))
  return {
    entryPoint: PERMISSION_ENTRY_POINTS.TREATMENT_FORM,
    anchor: 'Tratamento salvo',
    preview: reminder ? { title: reminder.title, body: reminder.body, medicineName: reminder.medicineName, verb: reminder.verb } : null,
  }
}

function coerceDose(form) {
  const raw = form.values.dosage_per_intake
  if (typeof raw !== 'string' || raw === '') return raw
  const normalized = raw.replace(',', '.')
  const num = Number(normalized)
  if (!Number.isFinite(num)) return raw
  form.handleChange('dosage_per_intake', num)
  return num
}

async function resolveInlinePlan(planField, show) {
  if (planField.mode !== 'inline') return { ok: true, planId: null, useInline: false }
  const planName = planField.inline?.name?.trim()
  if (!planName) {
    show('Informe o nome do novo plano', { variant: 'error' })
    return { ok: false, planId: null, useInline: true }
  }
  const created = await treatmentPlanService.create({
    name: planName,
    color: planField.inline.color,
    emoji: planField.inline.emoji,
  })
  return { ok: true, planId: (created as any)?.id ?? null, useInline: true }
}

/** Depois de salvar: primeiro "já tomou hoje?", depois o preparo de push — um de cada vez, sem segurar o submit. */
async function followUpAfterSave(askToday: (() => Promise<void>) | null, primer: (() => Promise<unknown>) | null): Promise<void> {
  // Falha da pergunta não pode engolir o preparo de push (nem virar rejeição sem dono).
  if (askToday) await askToday().catch(() => {})
  if (primer) await primer().catch(() => {})
}

export function useProtocolFormSubmit({ editId, existing = null, form, medicine = null, planField, mutation, show, onValidateFail }) {
  // States
  const [submitting, setSubmitting] = useState(false)
  const { openPushPrimer } = usePushPrimer()
  const { askTakenToday } = useTakenToday()

  // Handlers
  // `options.onSaved`: quando fornecido (ex.: linha "Evolução do tratamento" — T018), salva o
  // protocolo SEM goBack e chama onSaved(result) pra encadear a navegação (create-on-transition).
  // FormActions passa o evento de press como 1º arg, por isso o typeof guard.
  const submit = useCallback(async (options?: { onSaved?: (result: any, extras?: { pushPrimer: OpenPushPrimerArgs | null }) => void }) => {
    const onSaved =
      options && typeof options.onSaved === 'function' ? options.onSaved : null
    if (submitting) return
    const currentDose = coerceDose(form)

    // Override em validate evita race com handleChange assíncrono que coerceDose
    // dispara — validate lê state da frame anterior; passamos o valor já coercido
    // explicitamente pra schema parse.
    const ok = form.validate({ dosage_per_intake: currentDose })
    if (!ok) {
      show('Verifique os campos destacados', { variant: 'error' })
      onValidateFail?.()
      return
    }

    // FR-018 (012 Fase B2): mg usa a concentração do medicamento (dosage_per_pill);
    // ela vem do cadastro do medicamento. A RPC consume_stock_fifo levanta erro
    // claro se a concentração estiver ausente — não duplicamos a checagem aqui.

    setSubmitting(true)
    try {
      const resolved = await resolveInlinePlan(planField, show)
      if (!resolved.ok) {
        setSubmitting(false)
        return
      }
      const planId = resolved.useInline
        ? resolved.planId
        : (form.values.treatment_plan_id || null)

      // FR-005: gravar a medida é ato do usuário — o save grava o que o campo mostra (escolha ou inferência).
      const measure = resolveTrackedMeasure(form.values, medicine)
      const payload = {
        ...form.values,
        dosage_per_intake: currentDose,
        treatment_plan_id: planId,
        tracked_measure: measure.value,
      }

      await persistDensity(form)

      const result = editId
        ? await mutation.update(editId, payload, { goBack: !onSaved, previous: existing, measureSource: measure.source })
        : await mutation.create(payload, {
          goBack: !onSaved,
          measureSource: measure.source,
          // 125 FR-020: no form a dose é sempre da pessoa (sem pré-montagem — smoke 1b, PO 19/11).
          doseSource: 'manual',
          dosePlausible: doseWarnings(medicine, currentDose, form.values.intake_unit ?? null).length === 0,
        })

      // Ponto de intenção #2 (120 US2/E-3): o pedido SAIU do submit. O preparo abre na raiz DEPOIS de
      // navegar (`goBack` já desmontou o form) — sem await: não segura o submit. Na escada (`onSaved`)
      // os args vão junto e o preparo abre no fim do fluxo (D-6, `useOfferPushPrimerOnLeave`).
      const primerArgs = !editId && result ? buildFormPrimerArgs(payload, medicine) : null
      // Com horário de hoje já passado, pergunta "já tomou?" ANTES do preparo de push.
      // Editar só pergunta quando a agenda mudou. Na escada (`onSaved`) o fluxo segue sem pergunta.
      if (!onSaved) {
        const askToday = !!result && (!editId || scheduleChanged(existing, payload))
        void followUpAfterSave(askToday ? () => askTakenToday({ protocol: { ...payload, ...result }, medicine, entryPoint: 'treatment_form', newTreatment: !editId }) : null, primerArgs ? () => offerPushPrimer(openPushPrimer, primerArgs) : null)
      }

      // T018: encadeia a navegação para o cadastro da escada com o protocolo já salvo.
      if (result && onSaved) {
        setSubmitting(false)
        onSaved(result, { pushPrimer: primerArgs })
        return
      }

      if (!result) setSubmitting(false)
    } catch (err) {
      setSubmitting(false)
      const verb = editId ? 'atualizar' : 'criar'
      show(err?.message ?? `Erro ao ${verb} tratamento`, { variant: 'error' })
    }
  }, [editId, existing, form, medicine, planField, mutation, show, submitting, onValidateFail, openPushPrimer, askTakenToday])

  return { submit, submitting }
}
