// Fuso do APARELHO (onde a pessoa está), relido quando o app volta ao primeiro plano.
// Nunca é persistido. Sem `Intl` completo (Hermes legado) cai para o fuso da agenda.

import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { getDeviceTimezone, isValidIanaTimezone } from '@dosiq/core'
import { getScheduleTimezoneNow } from './scheduleTimezone'

/** Fuso do aparelho agora; sem leitura válida, o da agenda. */
export function getDeviceTimezoneNow(): string {
  const tz = getDeviceTimezone()
  return isValidIanaTimezone(tz) ? tz : getScheduleTimezoneNow()
}

/** Fuso do aparelho como estado React, relido a cada volta ao primeiro plano. */
export function useDeviceTimezone(): string {
  const [tz, setTz] = useState<string>(() => getDeviceTimezoneNow())

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') setTz(getDeviceTimezoneNow())
    })
    return () => subscription.remove()
  }, [])

  return tz
}
