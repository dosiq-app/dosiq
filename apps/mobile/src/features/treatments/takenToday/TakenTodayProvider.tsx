// TakenTodayProvider — "Você já tomou/aplicou hoje?" hospedado na RAIZ.
//
// Na raiz pelo mesmo motivo do preparo de push: o form volta (`goBack`) ao salvar e o onboarding troca de
// árvore no `finish()`. Pergunta só com horário de HOJE já passado; sem ele, resolve na hora sem folha.

import React, { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { formatLocalDate, generateTodayPastInstances, getRawNow, getTodayLocal, getUserTime, parseISO, type GeneratedInstance } from '@dosiq/core'
import { getScheduleTimezoneNow } from '@shared/timezone'
import { instantToClock } from '@shared/timezone/instantToClock'
import { useToast } from '@shared/components/feedback/Toast'
import { logEvent } from '@platform/analytics/productAnalytics'
import { EVENTS, SURFACES } from '@platform/analytics/analyticsEvents'
import { emitDoseChanged } from '@platform/alarms/doseChangedBus'
import { takenTodayAnsweredProps } from '@dashboard/utils/setupQuestions'
import TakenTodaySheet from '@treatments/components/TakenTodaySheet'
import { registerTakenToday, type StockMode } from '@treatments/services/takenTodayService'
import { stockModeFor } from './stockModeFor'
import { alreadyTakenToday } from './alreadyTakenToday'
import { treatmentSummary } from './treatmentSummary'
import { useStockTracking } from '@shared/hooks/useStockTracking'
import { usePenDeviceSubscription } from '@shared/hooks/usePenDevice'
import { TakenTodayContext, type AskTakenTodayArgs, type Ctx } from './takenTodayContext'

const SNAPSHOTS_TAKEN = ['@dosiq/today-snapshot', '@dosiq/stock-snapshot', '@dosiq/treatments-snapshot']

interface OpenState {
  args: AskTakenTodayArgs
  instances: GeneratedInstance[]
  tz: string
  stockMode: StockMode
}

/** Horário no fuso do dono; `yesterday` quando a ocorrência é de ontem (tratamento recém-criado). */
function slotOf(i: GeneratedInstance, tz: string) {
  const day = formatLocalDate(getUserTime(parseISO(i.scheduled_for), tz))
  return { key: i.scheduled_for, label: instantToClock(i.scheduled_for, tz) ?? '', yesterday: day !== getTodayLocal(tz) }
}

/** O "agora" é lido no instante da pergunta, nunca congelado no render. */
async function openFor(
  args: AskTakenTodayArgs,
  stockTracking: boolean,
  resolver: { current: (() => void) | null },
  setBusy: (b: boolean) => void,
  setOpen: (o: OpenState) => void,
  generation: { current: number },
): Promise<void> {
  resolver.current?.()
  resolver.current = null
  const mine = ++generation.current
  const tz = getScheduleTimezoneNow()
  const instances = generateTodayPastInstances(args.protocol, getRawNow(), tz, args.protocol?.titration_steps ?? null, { sinceYesterday: args.newTreatment })
  if (instances.length === 0) return
  if (!args.newTreatment && (await alreadyTakenToday(args.protocol, tz))) return
  const stockMode = await stockModeFor(args, stockTracking)
  if (!stockMode) return
  // Outra pergunta começou durante as leituras: esta ficou velha e não abre por cima dela.
  if (mine !== generation.current) return
  return new Promise<void>((resolve) => {
    resolver.current = resolve
    setBusy(false)
    setOpen({ args, instances, tz, stockMode })
  })
}

export function TakenTodayProvider({ children }: { children: ReactNode }) {
  // States
  const [open, setOpen] = useState<OpenState | null>(null)
  const [busy, setBusy] = useState(false)
  const resolver = useRef<(() => void) | null>(null)
  const generation = useRef(0)
  const { show } = useToast()
  const { enabled: stockTracking } = useStockTracking()
  usePenDeviceSubscription()

  // Memos
  const value = useMemo<Ctx>(() => ({ askTakenToday: (args) => openFor(args, stockTracking, resolver, setBusy, setOpen, generation) }), [stockTracking])
  const slots = useMemo(
    () => (open ? open.instances.map((i) => slotOf(i, open.tz)) : []),
    [open]
  )

  // Handlers
  const settle = useCallback(() => {
    const r = resolver.current
    resolver.current = null
    setOpen(null)
    setBusy(false)
    r?.()
  }, [])

  const onDismiss = useCallback(() => {
    if (!open || busy) return
    logEvent(EVENTS.TAKEN_TODAY_ANSWERED, { ...takenTodayAnsweredProps('no', 0, open.args.entryPoint), surface: SURFACES.MOBILE })
    settle()
  }, [open, busy, settle])

  const onConfirm = useCallback(async (keys: string[]) => {
    if (!open || busy || keys.length === 0) return
    const chosen = open.instances.filter((i) => keys.includes(i.scheduled_for))
    if (chosen.length === 0) return
    setBusy(true)
    let failed = chosen.length
    try {
      const result = await registerTakenToday(chosen, { entryPoint: open.args.entryPoint, stockMode: open.stockMode })
      failed = result.failed
      if (result.registered > 0) {
        await AsyncStorage.multiRemove(SNAPSHOTS_TAKEN).catch(() => {})
        emitDoseChanged()
      }
    } catch {
      // erro de rede/banco: nada registrado — o toast avisa e a pessoa registra pela Hoje.
    }
    logEvent(EVENTS.TAKEN_TODAY_ANSWERED, { ...takenTodayAnsweredProps('yes', chosen.length, open.args.entryPoint), surface: SURFACES.MOBILE })
    if (failed > 0) show('Não foi possível registrar a dose de hoje. Registre pela tela Hoje.', { variant: 'error', duration: 6000 })
    else show('Dose de hoje registrada', { variant: 'success', duration: 2000 })
    settle()
  }, [open, busy, settle, show])

  const presentation = open?.args.medicine?.presentation
  return (
    <TakenTodayContext.Provider value={value}>
      {children}
      <TakenTodaySheet
        visible={!!open}
        summary={open ? treatmentSummary(open.args) : ''}
        verb={presentation === 'injetavel' ? 'aplicou' : 'tomou'}
        origin={open?.args.newTreatment === false ? 'updated' : 'created'}
        slots={slots}
        busy={busy}
        onConfirm={(keys) => { void onConfirm(keys) }}
        onDismiss={onDismiss}
      />
    </TakenTodayContext.Provider>
  )
}
