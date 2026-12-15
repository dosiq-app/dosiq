import { useCallback, useEffect, useState } from 'react'
import { getRawNow } from '@dosiq/core'
import { nativeStorageAdapter } from '@platform/storage/nativeStorageAdapter'
import { loadTravelMode, useDeviceTimezone, useDisplayTimezone, useScheduleTimezoneLoaded, useTravelMode } from '@shared/timezone'
import { hasRemindableTreatment } from '@dashboard/utils/hasRemindableTreatment'
import { timezoneCandidate, tzMismatchDismissKey } from '@dashboard/utils/timezoneMismatch'

/**
 * Elegibilidade do card "Fuso diferente" + dispensa ("Manter"), gravada com o fuso do aparelho:
 * volta só quando o aparelho mudar de fuso de novo. Compara o aparelho com o fuso EXIBIDO: em modo
 * viagem no fuso do aparelho, não há card (só o chip).
 */
export function useTimezoneMismatch(userId: string | null | undefined, protocols: any[]) {
  const deviceTz = useDeviceTimezone()
  const scheduleTz = useDisplayTimezone()
  const scheduleLoaded = useScheduleTimezoneLoaded()
  const travel = useTravelMode()
  const [stored, setStored] = useState<{ userId: string | null; tz: string | null; read: boolean }>({ userId: null, tz: null, read: false })
  const current = stored.userId === (userId ?? null) ? stored : { userId: userId ?? null, tz: null, read: false }

  useEffect(() => {
    let alive = true
    if (!userId) return () => { alive = false }
    // Modo viagem e dispensa lidos antes de decidir: sem isso o card pisca para quem está em viagem.
    const dismissed = nativeStorageAdapter.getItem(tzMismatchDismissKey(userId)).catch(() => null)
    Promise.all([loadTravelMode(userId).catch(() => {}), dismissed])
      .then(([, raw]) => { if (alive) setStored({ userId, tz: raw || null, read: true }) })
    return () => { alive = false }
  }, [userId])

  const dismiss = useCallback(() => {
    if (!userId) return
    setStored({ userId, tz: deviceTz, read: true })
    nativeStorageAdapter.setItem(tzMismatchDismissKey(userId), deviceTz).catch(() => {})
  }, [userId, deviceTz])

  // Sem a dispensa lida, não decide: evita o card piscar para quem já tocou "Manter".
  const candidate = current.read
    ? timezoneCandidate({
        deviceTz,
        scheduleTz,
        scheduleLoaded,
        hasScheduledTreatment: hasRemindableTreatment(protocols),
        dismissedDeviceTz: current.tz,
        homeTz: travel?.homeTz ?? null,
        travelStartedOnTz: travel?.startedOnTz ?? null,
        at: getRawNow(),
      })
    : null

  return { candidate, userId: userId ?? null, deviceTz, scheduleTz, returnHomeTz: candidate?.payload?.returnHomeTz ?? null, travelHomeTz: travel?.homeTz ?? null, dismiss }
}
