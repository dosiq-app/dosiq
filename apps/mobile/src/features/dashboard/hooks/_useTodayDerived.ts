import { useMemo } from 'react'
import {
  STOCK_LOW_DAYS,
  getTodayLocal,
  parseISO,
  computeAdherenceFromInstances,
  addDays,
  getRawNow,
  splitDayTimeline,
  classifyDose,
  formatLocalDate,
  getStartOfDayISO,
  getScheduleTimezone,
} from '@dosiq/core'

/** Início (ms) do dia `dayStr + offset` no fuso da agenda — fronteira de dia real, não a do aparelho. */
function dayStartMs(dayStr: string, offset: number, tz: string): number {
  return parseISO(getStartOfDayISO(formatLocalDate(addDays(dayStr, offset)), tz)).getTime()
}

/**
 * Mapeia o estado real da ocorrência (`dose_instances.status` + zona temporal) para
 * o rótulo de timeline consumido pelo card. Espelha o web (R-166): a zona vem de
 * `classifyDose` pelo instante ABSOLUTO (`scheduled_for`), honrando a tolerância
 * dinâmica da ocorrência (não 120min fixo) — cross-meia-noite correto (AP-194).
 */
function toTimelineStatus(item, nowRaw) {
  if (item.isRegistered) return 'TOMADA'
  if (item.status === 'missed') return 'PERDIDA'
  const zone = classifyDose(item.scheduledFor, nowRaw, 120, 60, 240, false, item.toleranceMinutes)
  if (zone === 'late') return 'ATRASADA'
  if (zone === 'now') return 'PROXIMA'
  if (zone === 'upcoming' || zone === 'later') return 'PLANEJADA'
  // 120 C (US9 · FR-014): pending pós-tolerância (zona null) ainda não varrida p/ missed pelo cron
  // é SEM_REGISTRO — o dia ainda é corrigível (registrar tardio pela ocorrência, pular com o
  // instante = horário previsto). Só `missed` (dia fechado) é PERDIDA.
  return 'SEM_REGISTRO'
}

/**
 * Hook privado para derivação de dados do Dashboard Hoje.
 *
 * F4.3b: a timeline do dia passa a vir de `dose_instances` materializadas (status
 * real `taken`/`missed`/`pending` + `scheduled_for` absoluto) via core
 * `buildDoseItemsFromInstances`/`classifyDose` (CON-024), em paridade com o web e
 * com a adesão (F3.3). Sai a inferência ±2h sobre logs (`calculateDosesByDate`),
 * que reintroduzia slot fantasma cross-meia-noite e tolerância fixa. tz default SP
 * (residual G1 mobile — auto-detecção/expat é follow-up).
 */
/**
 * Limiar do banner "Estoque Baixo" do Hoje — o limiar ÚNICO da previsão canônica (072 D-6). Mantido
 * como nome local só para o aviso de compra (`SUPPLY_NOTICE_MAX_DAYS`); a decisão de alertar é
 * `forecast.alertExpected` (117 B, T014b).
 */
export const STOCK_ALERT_MAX_DAYS = STOCK_LOW_DAYS

/**
 * Alertas de estoque do Hoje (090 D-5 · INV-3). Deriva dos itens da ABA ESTOQUE
 * (`transformStockData` via `useStock().data.active`) — única fórmula de dias restantes do mobile.
 * A versão anterior filtrava `data.medicines` por um `daysRemaining` que o mapa do dashboard nunca
 * teve: `stockAlerts` era sempre `[]` e o banner nunca aparecia (desde a75d8c31).
 *
 * Dias em inteiros por `Math.floor`, como a aba Estoque exibe (`StockLevelBadge`). Consumo zero
 * (`Infinity`, ex.: "quando necessário") ou valor não-finito fica fora.
 *
 * 103 G1: o alerta leva `dosesRemaining`/`isDailyStock` da mesma fonte (ADR-067) para o banner
 * falar em doses no plano não diário — semanal com 1 aplicação dá 7 dias de runway, mas é 1 dose.
 */
function isStockAlert(it) {
  if (it.forecast) return it.forecast.alertExpected === true
  return Number.isFinite(it.daysRemaining) && Math.floor(it.daysRemaining) <= STOCK_LOW_DAYS
}

export function deriveStockAlerts(stockItems) {
  if (!Array.isArray(stockItems)) return []
  return stockItems
    // 105 G4: zerar é o plano (mensal / etapa de passagem) ⇒ não é falta. Só `false` explícito cala:
    // ausente (cache antigo, leitura falhou) segue alertando (INV-2).
    // 117 B (T014b): quem alerta é a previsão canônica (`alertExpected` = crítico em regime contínuo/PRN)
    // — o mesmo número do servidor. Cache antigo sem `forecast` (≤ 24h): mesma regra pelo limiar único.
    .filter((it) => it && it.runwayAlertExpected !== false && isStockAlert(it))
    .map((it) => ({
      medicineId: it.id,
      medicineName: it.name,
      daysRemaining: it.forecast?.daysRemaining ?? Math.floor(it.daysRemaining),
      dosesRemaining: it.dosesRemaining,
      isDailyStock: it.isDailyStock,
      // 120 C: degrau da régua sai da canônica (CON-046); ausente (cache antigo) ⇒ regra local espelho.
      isZero: it.forecast?.isZero,
      isUrgent: it.forecast?.isUrgent,
    }))
}

/** Janela do aviso neutro de próxima compra no Hoje (105 G-B5: mesmo limite do banner de falta). */
export const SUPPLY_NOTICE_MAX_DAYS = STOCK_ALERT_MAX_DAYS

/** Dias de calendário entre duas datas YYYY-MM-DD (aritmética UTC numérica, R-020). */
function calendarDaysBetween(from: string, to: string): number | null {
  const re = /^(\d{4})-(\d{2})-(\d{2})$/
  const a = re.exec(from)
  const b = re.exec(to)
  if (!a || !b) return null
   
  const ms = Date.UTC(+b[1], +b[2] - 1, +b[3]) - Date.UTC(+a[1], +a[2] - 1, +a[3])
  return Math.round(ms / 86_400_000)
}

/**
 * Avisos neutros de próxima compra do Hoje (105 FR-009 / G-B5): itens elegíveis com data `due` do
 * core faltando 0..7 dias. A data vem pronta do item (`attachSupplyRunway` → `computeSupplyDate`);
 * aqui só se filtra a janela. Mais próximo primeiro.
 */
export function deriveSupplyNotices(stockItems, today: string, protocols: any[] = []) {
  if (!Array.isArray(stockItems)) return []
  // S-17: cadência do tratamento de origem (o título dizia "mensal" para tudo).
  const protocolById = new Map((protocols ?? []).filter(Boolean).map((p) => [p.id, p]))
  const nameById = new Map(stockItems.filter(Boolean).map((it) => [it.id, it.name]))
  return stockItems
    .filter((it) => it?.runwayAlertExpected === false && it.supply?.status === 'due')
    .map((it) => ({
      medicineId: it.id,
      medicineName: it.name,
      reason: it.supply.reason,
      date: it.supply.date,
      buyMedicineId: it.supply.medicineId,
      buyMedicineName: it.supplyBuyName ?? nameById.get(it.supply.medicineId) ?? null,
      daysUntil: calendarDaysBetween(today, it.supply.date),
      frequency: protocolById.get(it.supply.protocolId)?.frequency ?? null,
      intervalDays: protocolById.get(it.supply.protocolId)?.interval_days ?? null,
    }))
    .filter((n) => n.daysUntil !== null && n.daysUntil >= 0 && n.daysUntil <= SUPPLY_NOTICE_MAX_DAYS)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * 125 fatia 2 · FR-034 (emenda PO smoke 18/11): tratamento ativo que COMEÇA adiante (seção `scheduled`,
 * `future_start`) sem estoque para a 1ª dose avisa como a próxima etapa da titulação — mesmo aviso neutro
 * de compra (`supplyNoticeCopy` default), na mesma janela (0..7 dias). Etapa de escada fica fora (já tem
 * `step_switch`); sem data de início ou sem previsão (cache antigo) ⇒ nada (falha fechada).
 */
export function deriveScheduledStartNotices(scheduledItems, today: string) {
  if (!Array.isArray(scheduledItems)) return []
  return scheduledItems
    .filter((it) => it?.scheduled?.kind === 'future_start' && !!it.scheduled.startsOn && !!it.forecast)
    .filter((it) => it.forecast.isZero === true || (Number.isFinite(it.dosesRemaining) && it.dosesRemaining < 1))
    .map((it) => {
      const origin = it.scheduled.countingProtocols?.[0] ?? null
      return {
        medicineId: it.id,
        medicineName: it.name,
        reason: 'future_start',
        date: it.scheduled.startsOn,
        buyMedicineId: it.id,
        buyMedicineName: it.name,
        daysUntil: calendarDaysBetween(today, it.scheduled.startsOn),
        frequency: origin?.frequency ?? null,
        intervalDays: origin?.interval_days ?? null,
      }
    })
    .filter((n) => n.daysUntil !== null && n.daysUntil >= 0 && n.daysUntil <= SUPPLY_NOTICE_MAX_DAYS)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * @param data  snapshot carregado por `useTodayData`
 * @param now   "agora" do relógio do Hoje (103 A, FR-A2). Ausente ⇒ `getRawNow()` no cálculo.
 *
 * RC3 A-1: dois memos. As ZONAS dependem do relógio (`[data, now]`); as estatísticas 7d/7d (14 dias
 * de `dose_instances`) só mudam com dados novos (`[data]`) — o tick de 1 min não as recalcula.
 */
export function useTodayDerived(data, now?: Date) {
  const stats = useMemo(() => {
    if (!data) return null
    // Adesão por dia da AGENDA (`scheduleTimezone`), não do fuso exibido em viagem.
    const tz = getScheduleTimezone({ timezone: data.scheduleTimezone ?? data.timezone })
    const todayStr = getTodayLocal(tz)
    const instances = data.doseInstances || []

    // 2. Estatísticas e tendências ← dose_instances (S3.6/ADR-054): adesão =
    // taken/(taken+missed), skipped_* neutro. Janela 7d (atual) vs 7d (anterior).
    // scheduled_for é instante absoluto; o filtro por dia usa as fronteiras do dia no fuso da agenda.
    const curStart = dayStartMs(todayStr, -6, tz)
    const curEnd = dayStartMs(todayStr, 1, tz)
    const prevStart = dayStartMs(todayStr, -13, tz)
    const prevEnd = curStart
    const inWindow = (inst, start, end) => {
      if (!inst?.scheduled_for) return false
      const t = parseISO(inst.scheduled_for).getTime()
      return t >= start && t < end
    }
    const curAgg = computeAdherenceFromInstances(instances.filter((i) => inWindow(i, curStart, curEnd)))
    const prevAgg = computeAdherenceFromInstances(instances.filter((i) => inWindow(i, prevStart, prevEnd)))
    const score = Math.round((curAgg.rate ?? 0) * 100)
    const prevScore = Math.round((prevAgg.rate ?? 0) * 100)
    const hasPreviousData = (prevAgg.taken + prevAgg.missed) > 0

    return {
      taken: curAgg.taken,
      missed: curAgg.missed,
      expected: curAgg.taken + curAgg.missed,
      score,
      trend: hasPreviousData ? (score - prevScore) : 0,
      hasPreviousData,
    }
  }, [data])

  return useMemo(() => {
    if (!data) return null

    // F4.3f.1: fuso do perfil governa "hoje" + partição cross-dia. Fallback SP.
    const tz = getScheduleTimezone(data)
    const nowRaw = now ?? getRawNow()
    const protocols = data.protocols || []
    const instances = data.doseInstances || []

    // 1. Timeline do dia + "Pendências de ontem" ← dose_instances (status real, instante
    // absoluto). `data.doseInstances` traz a janela de 14d (p/ a tendência de adesão abaixo);
    // `splitDayTimeline` (core CON-024) particiona em today (dia local) + carryOver (ontem
    // ainda pending dentro da tolerância) — mesma mecânica do web (R-231), sem duplicar
    // fronteiras. F4.3e: carry-over deixa de sumir (bug herdado do day-bound de F4.3b).
    const protocolById = new Map(protocols.filter(Boolean).map((p) => [p.id, p]))
    const { carryOver: carryItems, today: todayItems, lookAhead: aheadItems } = splitDayTimeline(
      instances,
      protocols,
      { now: nowRaw, tz }
    )
    // TODO(040-strict): protocolById não tipado (nível B)
    const mapToTimeline = (item) => {
      const protocol: any = protocolById.get(item.protocolId) || null
      return {
        id: item.instanceId,
        instanceId: item.instanceId,
        scheduledTime: item.scheduledTime,
        scheduledFor: item.scheduledFor,
        status: item.status,
        isRegistered: item.isRegistered,
        timelineStatus: toTimelineStatus(item, nowRaw),
        protocol,
        medicine: protocol?.medicine || null,
        // R-299 (120 C): identidade congelada na ocorrência — o card e o "sem registro" exibem esta.
        medicineId: item.medicineId ?? null,
        medicineName: item.medicineName ?? null,
      }
    }
    const byScheduledTime = (a, b) => (a.scheduledTime || '').localeCompare(b.scheduledTime || '')
    const timeline = todayItems.map(mapToTimeline).sort(byScheduledTime)
    const carryOver = carryItems.map(mapToTimeline).sort(byScheduledTime)
    const lookAhead = aheadItems.map(mapToTimeline).sort(byScheduledTime)

    return {
      ...data,
      stats,
      timeline,
      carryOver,
      lookAhead,
    }
  }, [data, now, stats])
}
