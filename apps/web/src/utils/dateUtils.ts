/**
 * Date Utilities - Proxy para @dosiq/core
 * Unificado na Onda 8.8 para evitar duplicação e inconsistências de fuso horário.
 *
 * R-129: Utilitários puros devem residir no pacote Core.
 *
 * ADR-143: no core o fuso é obrigatório. A web (feature-frozen) segue em São Paulo —
 * as versões abaixo fixam esse fuso por padrão e sobrepõem as do core (export local
 * tem precedência sobre `export *`). Código web importa datas SEMPRE daqui.
 */
import {
  DEFAULT_TIMEZONE,
  buildDoseItemsFromInstances as coreBuildDoseItemsFromInstances,
  daysAgoLabel as coreDaysAgoLabel,
  getEndOfDayISO as coreGetEndOfDayISO,
  getNow as coreGetNow,
  getRawNow as coreGetRawNow,
  getStartOfDayISO as coreGetStartOfDayISO,
  getTodayLocal as coreGetTodayLocal,
  getUserTime as coreGetUserTime,
  getYesterdayLocal as coreGetYesterdayLocal,
} from '@dosiq/core'

export * from '@dosiq/core'

export function getNow(tz: string = DEFAULT_TIMEZONE): Date {
  return coreGetNow(tz)
}

export function getTodayLocal(tz: string = DEFAULT_TIMEZONE): string {
  return coreGetTodayLocal(tz)
}

export function getYesterdayLocal(tz: string = DEFAULT_TIMEZONE): string {
  return coreGetYesterdayLocal(tz)
}

export function getStartOfDayISO(dateStr: string, tz: string = DEFAULT_TIMEZONE): string {
  return coreGetStartOfDayISO(dateStr, tz)
}

export function getEndOfDayISO(dateStr: string, tz: string = DEFAULT_TIMEZONE): string {
  return coreGetEndOfDayISO(dateStr, tz)
}

export function getUserTime(date: Date = coreGetRawNow(), tz: string = DEFAULT_TIMEZONE): Date {
  return coreGetUserTime(date, tz)
}

export function buildDoseItemsFromInstances(
  instances: Parameters<typeof coreBuildDoseItemsFromInstances>[0],
  protocols: Parameters<typeof coreBuildDoseItemsFromInstances>[1],
  tz: string = DEFAULT_TIMEZONE
) {
  return coreBuildDoseItemsFromInstances(instances, protocols, tz)
}

export function daysAgoLabel(
  scheduledFor: Parameters<typeof coreDaysAgoLabel>[0],
  now: Date,
  tz: string = DEFAULT_TIMEZONE
) {
  return coreDaysAgoLabel(scheduledFor, now, tz)
}
