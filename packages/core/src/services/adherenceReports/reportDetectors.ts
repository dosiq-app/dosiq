/**
 * Detectores do insight semanal sobre a rotina registrada pela usuária (ADR-137).
 *
 * H — horário deslocado: as tomadas dela caem de forma consistente fora da tolerância, do mesmo
 *     lado do horário agendado. O horário proposto vem SÓ das tomadas dela (agendado + mediana dos
 *     desvios, arredondado a 15 min); o app nunca escolhe o valor.
 * L — lacunas concentradas: doses sem registro se concentram num turno ou num remédio.
 *
 * Denominador = doses previstas da janela = `taken` + `missed`; pulada/pausada ficam fora.
 */

export type ReportDoseStatus = 'pending' | 'taken' | 'missed' | 'skipped_user' | 'skipped_paused' | string

export interface ReportDose {
  protocolId: string | null
  medicineId: string | null
  medicineName: string
  /** Horário agendado local `HH:MM`. */
  scheduleTime: string
  scheduledForMs: number
  toleranceMinutes: number | null
  status: ReportDoseStatus
  takenAtMs: number | null
}

export const TIMING_MIN_SAMPLES = 5
export const TIMING_MIN_SHARE = 0.6
export const TIMING_MAX_IQR_MINUTES = 30
/**
 * Desvio que conta como hábito fora do horário. Fixo, e NÃO a tolerância da dose: a tolerância
 * decide se a dose foi perdida (2 h por padrão); usá-la aqui faria o H só enxergar tomadas que já
 * seriam perdidas.
 */
export const TIMING_DRIFT_MINUTES = 30
export const TIMING_ROUND_MINUTES = 15
export const TIMING_SUPPRESSION_DAYS = 28
export const GAPS_MIN_MISSED = 2
export const GAPS_MIN_SHARE = 0.4

const MS_PER_MINUTE = 60 * 1000
const MINUTES_PER_DAY = 24 * 60

const isDue = (d: ReportDose) => d.status === 'taken' || d.status === 'missed'

/** Chave de supressão do H: protocolo × horário agendado. */
export function timingKey(protocolId: string, scheduleTime: string): string {
  return `${protocolId}|${scheduleTime}`
}

function toMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

function fromMinutes(total: number): string {
  const t = ((total % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

/** Quantil por interpolação linear sobre lista ORDENADA. */
function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function groupBy<T>(items: ReadonlyArray<T>, key: (t: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    if (k === null) continue
    const list = map.get(k)
    if (list) list.push(item)
    else map.set(k, [item])
  }
  return map
}

export interface TimingShift {
  protocolId: string
  medicineName: string
  scheduleTime: string
  proposedTime: string
  direction: 'later' | 'earlier'
  samples: number
  due: number
}

type ShiftCandidate = TimingShift & { share: number }

/** Desvios (min) das tomadas e os que passaram do desvio de hábito, por lado. */
function deviationsOf(group: ReadonlyArray<ReportDose>) {
  const deviations: number[] = []
  const later: number[] = []
  const earlier: number[] = []
  for (const d of group) {
    if (d.status !== 'taken' || d.takenAtMs === null) continue
    const dev = (d.takenAtMs - d.scheduledForMs) / MS_PER_MINUTE
    deviations.push(dev)
    if (dev > TIMING_DRIFT_MINUTES) later.push(dev)
    else if (dev < -TIMING_DRIFT_MINUTES) earlier.push(dev)
  }
  return { deviations, later, earlier }
}

/** Avalia um par protocolo × horário contra os limiares do H; null ⇒ não dispara. */
function evaluateTimingGroup(group: ReadonlyArray<ReportDose>): ShiftCandidate | null {
  const scheduledMinutes = toMinutes(group[0].scheduleTime)
  if (scheduledMinutes === null) return null
  const { deviations, later, earlier } = deviationsOf(group)
  if (deviations.length < TIMING_MIN_SAMPLES) return null
  if (later.length > 0 && earlier.length > 0) return null
  // Hábito de horário se mede nas TOMADAS: a dose perdida já é assunto do L.
  const drifted = later.length > 0 ? later : earlier
  const share = drifted.length / deviations.length
  if (share < TIMING_MIN_SHARE) return null

  // Consistência e horário proposto saem só das tomadas deslocadas (o hábito em si).
  const sorted = [...drifted].sort((a, b) => a - b)
  if (quantile(sorted, 0.75) - quantile(sorted, 0.25) > TIMING_MAX_IQR_MINUTES) return null
  const rounded = Math.round(quantile(sorted, 0.5) / TIMING_ROUND_MINUTES) * TIMING_ROUND_MINUTES
  if (rounded === 0) return null

  return {
    protocolId: group[0].protocolId as string,
    medicineName: group[0].medicineName,
    scheduleTime: fromMinutes(scheduledMinutes),
    proposedTime: fromMinutes(scheduledMinutes + rounded),
    direction: later.length > 0 ? 'later' : 'earlier',
    samples: deviations.length,
    due: group.length,
    share,
  }
}

/** H: o par protocolo × horário com maior proporção de tomadas deslocadas, ou null. */
export function detectTimingShift(
  doses: ReadonlyArray<ReportDose>,
  suppressedKeys: ReadonlySet<string> = new Set()
): TimingShift | null {
  const groups = groupBy(doses.filter(isDue), (d) => (d.protocolId ? timingKey(d.protocolId, d.scheduleTime) : null))
  let best: ShiftCandidate | null = null
  for (const [key, group] of groups) {
    if (suppressedKeys.has(key)) continue
    const candidate = evaluateTimingGroup(group)
    if (candidate && (!best || candidate.share > best.share)) best = candidate
  }
  if (!best) return null
  const { share: _share, ...shift } = best
  return shift
}

export type DayShift = 'morning' | 'afternoon' | 'night'

/** Turno pelo horário agendado local: manhã 05–12 · tarde 12–18 · noite 18–05. */
export function dayShiftOf(scheduleTime: string): DayShift | null {
  const min = toMinutes(scheduleTime)
  if (min === null) return null
  const hour = Math.floor(min / 60)
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 18) return 'afternoon'
  return 'night'
}

export type ConcentratedGaps =
  | { kind: 'shift'; shift: DayShift; missed: number; due: number; protocolId: string | null }
  | { kind: 'medicine'; medicineName: string; missed: number; due: number; protocolId: string | null }

function mostMissedProtocol(group: ReadonlyArray<ReportDose>): string | null {
  const counts = new Map<string, number>()
  for (const d of group) {
    if (d.status === 'missed' && d.protocolId) counts.set(d.protocolId, (counts.get(d.protocolId) ?? 0) + 1)
  }
  let best: string | null = null
  let bestCount = 0
  for (const [id, n] of counts) {
    if (n > bestCount) {
      best = id
      bestCount = n
    }
  }
  return best
}

/** L: grupo (turno ou tratamento — remédio quando a dose não aponta tratamento) com ≥2 sem registro somando ≥40 % das doses dele; o maior vence. */
export function detectConcentratedGaps(doses: ReadonlyArray<ReportDose>): ConcentratedGaps | null {
  const due = doses.filter(isDue)
  let best: ConcentratedGaps | null = null

  const consider = (candidate: ConcentratedGaps) => {
    if (candidate.missed < GAPS_MIN_MISSED || candidate.missed / candidate.due < GAPS_MIN_SHARE) return
    if (!best || candidate.missed > best.missed || (candidate.missed === best.missed && candidate.kind === 'medicine')) {
      best = candidate
    }
  }

  for (const [shift, group] of groupBy(due, (d) => dayShiftOf(d.scheduleTime))) {
    const missed = group.filter((d) => d.status === 'missed').length
    consider({ kind: 'shift', shift: shift as DayShift, missed, due: group.length, protocolId: mostMissedProtocol(group) })
  }
  for (const [, group] of groupBy(due, (d) => d.protocolId ?? d.medicineId ?? d.medicineName)) {
    const missed = group.filter((d) => d.status === 'missed').length
    consider({ kind: 'medicine', medicineName: group[0].medicineName, missed, due: group.length, protocolId: mostMissedProtocol(group) })
  }
  return best
}
