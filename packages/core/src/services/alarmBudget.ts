// alarmBudget.ts — quais doses críticas viram alarme local, dentro do teto de triggers do SO.
//
// O SO limita quantas notificações agendadas um app guarda (iOS: 64 pendentes; Android: ~500
// alarmes exatos). Um trigger cobre todas as doses do mesmo minuto. A ordem de prioridade:
//   1. tratamento NÃO diário: as próximas `SPARSE_PRIORITY_COUNT` ocorrências — o mesmo número que
//      a agenda "Próximas doses" mostra; quem toma 1×/semana ou 1×/mês não tem motivo para abrir
//      o app entre as doses, então o alarme tem de estar armado desde a última abertura;
//   2. qualquer dose nas próximas `ALARM_FLOOR_HOURS` (diários);
//   3. o resto, da mais próxima para a mais distante, até `ALARM_HORIZON_DAYS`.
// Dentro de cada nível, a mais próxima primeiro. Dose no passado não ocupa trigger (o agendador não
// arma passado) e é devolvida como veio.

import { parseISOOrNull } from '../utils/dateUtils'
import { WINDOW_DAYS } from './doseInstancePlanner'

/** Teto de triggers armados pelo sync (soneca viva desconta). Folga para nag/soneca/avisos. */
export const ALARM_BUDGET = { ios: 58, android: 400 } as const
/** Janela que o diário sempre teve (nível 2). */
export const ALARM_FLOOR_HOURS = 72
/** Até onde o sync lê doses para o nível 3: o que o planner mantém gerado. */
export const ALARM_HORIZON_DAYS = WINDOW_DAYS
/** Ocorrências garantidas por tratamento não diário (= agenda "Próximas doses"). */
export const SPARSE_PRIORITY_COUNT = 3

const HOUR_MS = 60 * 60 * 1000

export interface AlarmBudgetItem {
  scheduledFor: string
  protocolId?: string | null
}

export interface AlarmBudgetOptions {
  /** Teto de triggers deste sync. */
  budget: number
  nowMs: number
  /** Triggers já ocupados fora desta seleção (sonecas vivas). */
  reserved?: number
  /** Tratamentos não diários (nível 1). */
  sparseProtocolIds?: ReadonlySet<string>
  floorHours?: number
  sparseCount?: number
}

/** Teto efetivo do SO para a plataforma; desconhecida ⇒ o menor (iOS). */
export function alarmBudgetFor(platform: string | null | undefined): number {
  return platform === 'android' ? ALARM_BUDGET.android : ALARM_BUDGET.ios
}

function _capacity(budget: number, reserved: number): number {
  const b = Number.isFinite(budget) ? Math.floor(budget) : 0
  const r = Number.isFinite(reserved) && reserved > 0 ? Math.floor(reserved) : 0
  return Math.max(0, b - r)
}

/** Nível (1 = mais prioritário) de cada trigger futuro. @private */
function _tiers<T extends AlarmBudgetItem>(
  groups: Map<number, T[]>,
  nowMs: number,
  sparse: ReadonlySet<string>,
  floorMs: number,
  sparseCount: number
): Map<number, number> {
  const tier = new Map<number, number>()
  const sortedTs = [...groups.keys()].sort((a, b) => a - b)
  const seenPerProtocol = new Map<string, number>()
  for (const ts of sortedTs) {
    let level = ts <= nowMs + floorMs ? 2 : 3
    const seenInGroup = new Set<string>()
    for (const it of groups.get(ts)!) {
      const pid = it.protocolId
      // Conta ocorrência por trigger (minuto), não por item: 2 itens do mesmo tratamento no mesmo
      // minuto são 1 ocorrência.
      if (!pid || !sparse.has(pid) || seenInGroup.has(pid)) continue
      seenInGroup.add(pid)
      const seen = seenPerProtocol.get(pid) ?? 0
      if (seen < sparseCount) level = 1
      seenPerProtocol.set(pid, seen + 1)
    }
    tier.set(ts, level)
  }
  return tier
}

/**
 * Subconjunto de `items` a armar: no máximo `budget − reserved` triggers futuros (mesmo minuto =
 * 1 trigger, sempre inteiro), por nível e depois por proximidade. Itens no passado voltam todos;
 * `scheduledFor` inválido sai. Preserva a ordem de entrada. Pura.
 */
export function selectAlarmBudget<T extends AlarmBudgetItem>(items: readonly T[], opts: AlarmBudgetOptions): T[] {
  const { nowMs, reserved = 0, sparseProtocolIds = new Set<string>() } = opts
  const floorMs = (opts.floorHours ?? ALARM_FLOOR_HOURS) * HOUR_MS
  const sparseCount = Math.max(0, Math.floor(opts.sparseCount ?? SPARSE_PRIORITY_COUNT))
  const capacity = _capacity(opts.budget, reserved)

  const tsOf = new Map<T, number>()
  const groups = new Map<number, T[]>()
  for (const it of items ?? []) {
    const ts = parseISOOrNull(it?.scheduledFor)?.getTime() ?? Number.NaN
    if (Number.isNaN(ts)) continue
    tsOf.set(it, ts)
    if (ts <= nowMs) continue
    if (!groups.has(ts)) groups.set(ts, [])
    groups.get(ts)!.push(it)
  }

  const tier = _tiers(groups, nowMs, sparseProtocolIds, floorMs, sparseCount)
  const chosen = new Set(
    [...groups.keys()]
      .sort((a, b) => tier.get(a)! - tier.get(b)! || a - b)
      .slice(0, capacity)
  )

  return (items ?? []).filter((it) => {
    const ts = tsOf.get(it)
    return ts !== undefined && (ts <= nowMs || chosen.has(ts))
  })
}

/**
 * Dos itens ARMADOS, quais podem virar prova `alarm_scheduled` (o servidor suprime o push).
 * Só níveis 1 e 2: um sync seguinte com teto menor (tratamento crítico novo, soneca) expulsa
 * primeiro o nível 3, e a prova já emitida não é revogada — dose expulsa com prova ficaria sem
 * alarme E sem push. Nível 3 fica armado sem prova: no pior caso, alarme + push. Passado volta. Pura.
 */
export function selectAlarmProofs<T extends AlarmBudgetItem>(
  armed: readonly T[],
  opts: Pick<AlarmBudgetOptions, 'nowMs' | 'sparseProtocolIds' | 'floorHours' | 'sparseCount'>
): T[] {
  const { nowMs, sparseProtocolIds = new Set<string>() } = opts
  const floorMs = (opts.floorHours ?? ALARM_FLOOR_HOURS) * HOUR_MS
  const sparseCount = Math.max(0, Math.floor(opts.sparseCount ?? SPARSE_PRIORITY_COUNT))

  const tsOf = new Map<T, number>()
  const groups = new Map<number, T[]>()
  for (const it of armed ?? []) {
    const ts = parseISOOrNull(it?.scheduledFor)?.getTime() ?? Number.NaN
    if (Number.isNaN(ts)) continue
    tsOf.set(it, ts)
    if (ts <= nowMs) continue
    if (!groups.has(ts)) groups.set(ts, [])
    groups.get(ts)!.push(it)
  }
  const tier = _tiers(groups, nowMs, sparseProtocolIds, floorMs, sparseCount)
  return (armed ?? []).filter((it) => {
    const ts = tsOf.get(it)
    return ts !== undefined && (ts <= nowMs || (tier.get(ts) ?? 3) <= 2)
  })
}
