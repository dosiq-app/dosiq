// Gravações das perguntas de cadastro da Hoje (spec 135 B): unidade da dose (AC5.1) e princípio
// declarado depois do "Não é" (AC5.2). Mesmas mutações dos forms (cache + alarmes); `undefined` = falhou.

import { useCallback } from 'react'
import { logEvent } from '@platform/analytics/productAnalytics'
import { EVENTS, SURFACES } from '@platform/analytics/analyticsEvents'
import type { TodaySetupState } from '@dashboard/hooks/useTodaySetup'
import { doseUnitAnsweredProps, massUnitFor, moleculeDeclaredProps, type MoleculeChoice } from '@dashboard/utils/setupQuestions'

/** Princípio como a pessoa escolheu + a classe GLP-1; sem marca, sem registro, sem caixa (PO-SEC-135-2). */
const DECLARED_INGREDIENT: Record<Exclude<MoleculeChoice, 'unknown'>, string> = {
  tirzepatida: 'Tirzepatida',
  semaglutida: 'Semaglutida',
}
const GLP1_CLASS_CODE = 'A10S'

type Run = (work: () => Promise<unknown>) => Promise<void>
type Update = (id: string, payload: Record<string, unknown>, opts?: any) => Promise<unknown>

export function useSetupQuestions({ setup, run, updateProtocol, updateMedicine }: {
  setup: TodaySetupState
  run: Run
  updateProtocol: Update
  updateMedicine: Update
}) {
  const { protocol, medicine } = setup

  // "mg"/"UI" grava a unidade e o número fica; "aplicações" = o nulo já é a contagem, só some a pergunta.
  const answerDoseUnit = useCallback((unitClass: 'mass' | 'count') => run(async () => {
    const result = unitClass === 'count'
      ? await setup.keepCountUnit().then(() => true)
      : await updateProtocol(protocol.id, { intake_unit: massUnitFor(medicine) }, { previous: protocol })
    if (result !== undefined) logEvent(EVENTS.SETUP_DOSE_UNIT_ANSWERED, { ...doseUnitAnsweredProps(unitClass, protocol?.id), surface: SURFACES.MOBILE })
    return result
  }), [run, setup, updateProtocol, protocol, medicine])

  const declareMolecule = useCallback((choice: MoleculeChoice) => run(async () => {
    if (choice !== 'unknown') {
      const row = await updateMedicine(medicine.id, {
        active_ingredient: DECLARED_INGREDIENT[choice],
        therapeutic_class_code: GLP1_CLASS_CODE,
      })
      if (row === undefined) return undefined
    }
    await setup.dismissLink()
    logEvent(EVENTS.SETUP_MOLECULE_DECLARED, { ...moleculeDeclaredProps(choice), surface: SURFACES.MOBILE })
    return true
  }), [run, setup, updateMedicine, medicine])

  return { answerDoseUnit, declareMolecule }
}
