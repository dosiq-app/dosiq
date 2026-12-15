import { isValidIanaTimezone, timezonesDiverge } from '@dosiq/core'
import type { AlertCandidate } from '@dashboard/utils/pickTodaySurfaces'

/** Fuso do aparelho em que a pessoa tocou "Manter" — por usuário e por aparelho. */
export const tzMismatchDismissKey = (userId: string) => `dosiq:tz-mismatch-dismiss:${userId}`

/** Dispensa vale enquanto o aparelho seguir no mesmo fuso; não expira por tempo. */
export function isTimezoneMismatchDismissed(deviceTz: string, dismissedDeviceTz: string | null | undefined): boolean {
  return typeof dismissedDeviceTz === 'string' && dismissedDeviceTz === deviceTz
}

export interface TimezoneCandidateInput {
  deviceTz: string
  /** Fuso em que os horários estão exibidos (agenda, ou viagem em vigor). */
  scheduleTz: string
  /** O fuso da agenda já veio do banco (antes disso é o padrão e compará-lo daria falso positivo). */
  scheduleLoaded: boolean
  hasScheduledTreatment: boolean
  dismissedDeviceTz: string | null
  /** Fuso de casa (agenda) quando o modo viagem está em vigor; `scheduleTz` é então o da viagem. */
  homeTz?: string | null
  /** Fuso do aparelho quando o modo viagem foi ligado: enquanto o aparelho seguir nele, sem card. */
  travelStartedOnTz?: string | null
  at: Date
}

export interface TimezoneCandidatePayload {
  /** Preenchido quando o aparelho voltou ao fuso de casa durante o modo viagem. */
  returnHomeTz: string | null
}

/**
 * Card "Fuso diferente": elegível quando aparelho e agenda têm offset diferente AGORA (nomes IANA
 * equivalentes no mesmo offset não contam) e há tratamento com horário.
 */
export function timezoneCandidate({
  deviceTz, scheduleTz, scheduleLoaded, hasScheduledTreatment, dismissedDeviceTz, homeTz = null, travelStartedOnTz = null, at,
}: TimezoneCandidateInput): AlertCandidate<TimezoneCandidatePayload> | null {
  if (!scheduleLoaded || !hasScheduledTreatment) return null
  if (!isValidIanaTimezone(deviceTz) || !isValidIanaTimezone(scheduleTz)) return null
  if (!timezonesDiverge(deviceTz, scheduleTz, at)) return null
  if (travelStartedOnTz && isValidIanaTimezone(travelStartedOnTz) && !timezonesDiverge(deviceTz, travelStartedOnTz, at)) return null
  const backHome = !!homeTz && isValidIanaTimezone(homeTz) && !timezonesDiverge(deviceTz, homeTz, at)
  return {
    kind: 'timezone',
    key: `timezone:${backHome ? 'return:' : ''}${deviceTz}`,
    dismissed: isTimezoneMismatchDismissed(deviceTz, dismissedDeviceTz),
    payload: { returnHomeTz: backHome ? homeTz : null },
  }
}
