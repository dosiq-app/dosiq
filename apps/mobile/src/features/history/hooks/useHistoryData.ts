import { useState, useEffect, useCallback, useMemo, startTransition } from 'react'
import {
  getTodayLocal,
  computeAdherenceFromInstances,
  computeStreakFromInstances,
  parseISO,
  getScheduleTimezone,
} from '@dosiq/core'
import { getScheduleTimezoneNow, setScheduleTimezoneFromSettings } from '@shared/timezone'
import { supabase } from '../../../platform/supabase/nativeSupabaseClient'
import { getHistoryTimeline, HISTORY_PAST_DAYS, HISTORY_FUTURE_DAYS } from '../services/historyTimelineService'

function shiftDateStr(dateStr, days) {
  // T12:00:00 evita UTC-midnight (R-020); parseISO do core no lugar de new Date()
  const d = parseISO(dateStr + 'T12:00:00')
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}


const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/

export function useHistoryData({ initialDay }: { initialDay?: string } = {}) {
  const [allItems, setAllItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedDay, setSelectedDay] = useState(() => (initialDay && DAY_KEY.test(initialDay) ? initialDay : getTodayLocal(getScheduleTimezoneNow())))
  const [timezone, setTimezone] = useState(() => getScheduleTimezoneNow())

  // ADR-054: KPIs usam apenas eventos de dose (nunca biomarkers)
  const doseItems = useMemo(() => allItems.filter(ev => ev.type === 'dose'), [allItems])
  const measureItems = useMemo(() => allItems.filter(ev => ev.type === 'biomarker'), [allItems])

  // Combinação para renderização (doses + medidas, ordenados pelo service)
  const instances = allItems

  const kpis = useMemo(() => {
    // Converte itens flat de volta ao shape mínimo que computeAdherenceFromInstances espera
    const adherenceData = computeAdherenceFromInstances(doseItems.map(ev => ({
      status: ev.status,
      scheduled_for: ev.scheduled_for,
    })))
    const adherence30d = Math.round(adherenceData.rate * 100)
    const streak = computeStreakFromInstances(doseItems.map(ev => ({
      status: ev.status,
      scheduled_for: ev.scheduled_for,
    })), { tz: timezone })

    const monthPrefix = getTodayLocal(timezone).slice(0, 7)
    // Conta taken de doses no mês corrente (ADR-054: biomarkers excluídos)
    const dosesThisMonth = doseItems.filter(ev => {
      if (ev.status !== 'taken') return false
      return ev.localDay?.startsWith(monthPrefix)
    }).length

    return { adherence30d, streak, dosesThisMonth }
  }, [doseItems, timezone])

  const today = getTodayLocal(timezone)
  const minDay = shiftDateStr(today, -(HISTORY_PAST_DAYS - 1))
  const maxDay = shiftDateStr(today, HISTORY_FUTURE_DAYS)

  // T007: usa localDay derivado pelo core (fuso correto, sem utcToLocalDateStr custom)
  const instancesForDay = useMemo(() => {
    return allItems.filter(ev => {
      if (ev.localDay !== selectedDay) return false
      if (ev.type === 'dose' && ev.status === 'skipped_paused') return false
      return true
    })
  }, [allItems, selectedDay])

  // Novo toque em push com outro dia, com a tela já montada.
  useEffect(() => {
    if (initialDay && DAY_KEY.test(initialDay)) startTransition(() => setSelectedDay(initialDay))
  }, [initialDay])

  const load = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)

      const session = await supabase.auth.getSession()
      const userId = session?.data?.session?.user?.id
      if (!userId) {
        setError('Usuário não autenticado')
        return
      }

      // Fuso sai em paralelo com protocolos/medidas dentro do service (não bloqueia a carga).
      const tzPromise = supabase
        .from('user_settings')
        .select('timezone')
        .eq('user_id', userId)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error) return getScheduleTimezoneNow()
          setScheduleTimezoneFromSettings(data)
          return getScheduleTimezone(data)
        }, () => getScheduleTimezoneNow())

      const items = await getHistoryTimeline(userId, {
        pastDays: HISTORY_PAST_DAYS,
        futureDays: HISTORY_FUTURE_DAYS,
        tz: tzPromise,
      })

      const tz = await tzPromise
      startTransition(() => setTimezone(tz))
      setAllItems(items)
    } catch (err) {
      setError(err?.message || 'Erro ao carregar histórico')
      console.error('[useHistoryData] load:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    startTransition(() => { load() })
  }, [load])

  return {
    instances,
    loading,
    error,
    selectedDay,
    setSelectedDay,
    kpis,
    instancesForDay,
    timezone,
    minDay,
    maxDay,
    refresh: load,
    measureItems,
  }
}
