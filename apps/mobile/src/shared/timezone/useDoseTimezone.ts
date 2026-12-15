import { getRawNow, timezoneCityLabel, timezonesDiverge } from '@dosiq/core'
import { useDeviceTimezone } from './deviceTimezone'
import { useScheduleTimezone, useScheduleTimezoneLoaded } from './scheduleTimezone'
import { useDisplayTimezone } from './travelMode'

/**
 * Cidade dos horários exibidos (agenda, ou viagem em vigor) quando o fuso do aparelho diverge dele no instante atual (offset, não
 * nome: Recife × Fortaleza não divergem); `null` quando coincidem. O fuso do aparelho é relido ao
 * voltar do background. Antes de o fuso da agenda vir do banco (ex.: alarme abrindo o app frio),
 * nada é dito: o padrão não é o fuso de quem usa. `zone: 'schedule'` é para horários que vêm
 * prontos no fuso da agenda (ex.: alarme), que o modo viagem não converte.
 */
export function useDoseTimezoneCity(zone: 'display' | 'schedule' = 'display'): string | null {
  const deviceTz = useDeviceTimezone()
  const displayTz = useDisplayTimezone()
  const agendaTz = useScheduleTimezone()
  const loaded = useScheduleTimezoneLoaded()
  if (!loaded) return null
  const tz = zone === 'schedule' ? agendaTz : displayTz
  return timezonesDiverge(deviceTz, tz, getRawNow()) ? timezoneCityLabel(tz) : null
}
