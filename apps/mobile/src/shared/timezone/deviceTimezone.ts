// Fuso do APARELHO (onde a pessoa está), relido quando o app volta ao primeiro plano.
// Nunca é persistido. Sem `Intl` completo (Hermes legado) cai para o fuso da agenda.

import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { getDeviceTimezone, isValidIanaTimezone } from '@dosiq/core'
import { getScheduleTimezoneNow, useScheduleTimezone } from './scheduleTimezone'

/** Fuso do aparelho agora; sem leitura válida, o da agenda. */
export function getDeviceTimezoneNow(): string {
  const tz = getDeviceTimezone()
  return isValidIanaTimezone(tz) ? tz : getScheduleTimezoneNow()
}

function readDeviceTimezone(): string | null {
  const tz = getDeviceTimezone()
  return isValidIanaTimezone(tz) ? tz : null
}

/**
 * Fuso do aparelho como estado React, relido a cada volta ao primeiro plano. Sem leitura válida,
 * acompanha o fuso da agenda ao vivo (não congela no fuso padrão de antes da carga dos ajustes).
 */
export function useDeviceTimezone(): string {
  const scheduleTz = useScheduleTimezone()
  const [rawTz, setRawTz] = useState<string | null>(readDeviceTimezone)

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') setRawTz(readDeviceTimezone())
    })
    return () => subscription.remove()
  }, [])

  return rawTz ?? scheduleTz
}
