// useAlarmScheduler.js — sincroniza os alarmes locais com dose_instances (Spec 001)
//
// Reuso da malha de @dosiq/core (R-231; precedente: _useTodayDerived.js):
//  - C: ensureInstancesUpTo(now+72h) por protocolo ativo → fecha gap de geração
//       (sem isso, buraco no high-water-mark = sem alarme).
//  - repo.getWindow(userId, from, to) → ocorrências até o horizonte (+ não diários mais longe);
//    `selectAlarmBudget` decide o que cabe no teto de triggers do SO.
//  - B: buildDoseItemsFromInstances(instances, protocols, tz) (CON-024) → DoseItem[]
//       com instanceId/scheduledFor(absoluto)/toleranceMinutes/medicineName, sem
//       inventar read raw nem coluna medicine_name.
//  - F: scheduledFor é instante absoluto → alarmService agenda direto, sem tz.
//  - G: filtramos status==='pending' (getWindow exclui nada; pausados já são
//       skipped_paused e não passam no filtro).
//
// OFF (FR-007 default) → cancelAll e não agenda. O re-sync também é chamado
// imperativamente após mutação de protocolo (FR-006 / insumo E).

import { useEffect } from 'react'
import { withTimeout } from '@shared/utils/withTimeout'
import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  createDoseInstanceRepository,
  createCriticalAuditService,
  buildDoseItemsFromInstances,
  ensureInstancesUpTo,
  getRawNow,
  addDays,
  parseISO,
  selectAlarmBudget,
  selectAlarmProofs,
  alarmBudgetFor,
  ALARM_HORIZON_DAYS,
  SPARSE_PRIORITY_COUNT,
  INTERVAL_DAYS_MAX,
} from '@dosiq/core'
import { supabase } from '@platform/supabase/nativeSupabaseClient'
import { alarmService } from './alarmService'
import { getSnoozeAnchors, getSnoozeAttempts, mergeSnoozeAnchors } from './snoozeAnchorStore'
import { readCapability, emitCapability } from '@platform/device/capabilityBulletin'

// Rede de segurança de geração: o planner/cron mantém ~30 d gerados; o sync só fecha o gap curto
// (gerar até o horizonte inteiro escreveria no banco a cada abertura do app).
const ENSURE_AHEAD_DAYS = 3
// Tratamento não diário: lê até as próximas SPARSE_PRIORITY_COUNT ocorrências do maior intervalo
// aceito (o que já estiver gerado — o mensal costuma ter 2 à frente).
const SPARSE_LOOK_AHEAD_DAYS = SPARSE_PRIORITY_COUNT * INTERVAL_DAYS_MAX
// 128 C-NN (smoke POCO 2026-11-24): uma leitura do Supabase que nunca resolve (nem com erro) prendia o
// sync inteiro — o alarme da dose recém-editada nunca era agendado e só o push de reserva tocava.
// Cada leitura tem teto; estourou ⇒ o sync falha (sem tocar nos alarmes já armados) e tenta de novo.
export const SYNC_STEP_TIMEOUT_MS = 10_000
export const SYNC_RETRY_MS = 15_000
// Geração do sync: um sync antigo que destrava DEPOIS de um mais novo não pode sobrescrevê-lo.
let syncGeneration = 0
const LOOK_BACK_DAYS = 1 // inclui doses recém-vencidas (cobre soneca de dose no T0/late)

// Auditoria de dose crítica (spec 042): dedupe do `alarm_scheduled`. syncAlarms roda a
// cada mudança de estado (cancelAll + re-agenda) → sem dedupe emitiria o mesmo scheduled
// dezenas de vezes (risco MEDIUM do analysis). Persistimos o conjunto de instanceIds já
// emitidos; a interseção com a janela atual poda ids não mais agendados (drop → re-emite
// só se a dose voltar a ser agendada, o que é um scheduling genuinamente novo).
const SCHEDULED_AUDIT_KEY = '@dosiq/audit/alarm_scheduled_ids'

// 054 FR-005: modo efetivo do alarme crítico NESTE aparelho. Só o iOS tem modo crítico (Android ⇒
// null, detail como antes). Leitura isolada e fail-open: jamais pode impedir a prova do 082.
async function _scheduledMode(count): Promise<'critical' | 'normal' | null> {
  if (Platform.OS !== 'ios' || count === 0) return null
  try {
    return (await alarmService.getCriticalAlertStatus()) ? 'critical' : 'normal'
  } catch {
    return null
  }
}

// 054 C-34: o `alarm_scheduled` é a PROVA que faz o servidor suprimir o push crítico (082 Slice C).
// Se o aparelho já sabe que o alarme não será entregue (notificações bloqueadas ou canal do alarme
// desligado no Android), emitir a prova cala os dois avisos — medido no smoke: canal desligado +
// prova ⇒ "suprimida_alarme" e nada chegou. Sem prova, o servidor manda o push. Fail-open: leitura
// indisponível ou com erro ⇒ emite como antes (jamais travar a prova por falha de leitura).
// Limite: prova JÁ emitida não é retirada ao bloquear depois — fica para o 082 Slice D.
async function _alarmUndeliverable(): Promise<boolean> {
  try {
    const read = alarmService.getCriticalAlarmDeviceStatus
    if (typeof read !== 'function') return false
    return (await read())?.kind === 'blocked'
  } catch {
    return false
  }
}

// 082 D2: boletim de capacidade — throttle, serialização e allowlist em `capabilityBulletin`.
export { CAPABILITY_AUDIT_KEY, CAPABILITY_REFRESH_MS } from '@platform/device/capabilityBulletin'

/**
 * `alarm_scheduled` do sync (spec 042) + boletim de capacidade (082 D2), fail-open TOTAL.
 * C-34: alarme que não vai chegar não vira prova. 082 D2: boletim NEGATIVO invalida no servidor a
 * prova já emitida; aqui ele zera o dedupe e NÃO emite prova nova (uma prova posterior ao negativo
 * o anularia). Ao voltar a capaz, o dedupe vazio faz o sync re-emitir `alarm_scheduled` — prova NOVA.
 * @param scheduledIds - ids de trigger que este sync agendou (instanceId ou `String(ts)` do grupo)
 */
async function _emitScheduledAudit(items, userId, scheduledIds: string[] = []) {
  try {
    const capability = userId && items.length > 0 ? await readCapability(scheduledIds) : null
    if (capability?.verdict.capable === false) {
      await emitCapability(capability, userId)
      await AsyncStorage.removeItem(SCHEDULED_AUDIT_KEY).catch(() => {})
      return
    }
    if (items.length > 0 && (await _alarmUndeliverable())) return
    await emitScheduledDedupe(items.map((it) => it.instanceId), userId, await _scheduledMode(items.length))
    if (capability) await emitCapability(capability, userId)
  } catch (err) {
    if (__DEV__) console.warn('[useAlarmScheduler] emit alarm_scheduled falhou (fail-open)', err?.message)
  }
}

async function emitScheduledDedupe(criticalIds, userId, mode: 'critical' | 'normal' | null = null) {
  if (!userId || criticalIds.length === 0) {
    // Sem doses críticas agendadas: zera o set (próxima dose re-emite).
    try {
      await AsyncStorage.removeItem(SCHEDULED_AUDIT_KEY)
    } catch {
      /* fail-open: dedupe é best-effort */
    }
    return
  }
  let prev = []
  try {
    const raw = await AsyncStorage.getItem(SCHEDULED_AUDIT_KEY)
    prev = raw ? JSON.parse(raw) : []
  } catch {
    prev = []
  }
  const prevSet = new Set(Array.isArray(prev) ? prev : [])
  const audit = createCriticalAuditService({ client: supabase })
  const toEmit = criticalIds.filter((id) => !prevSet.has(id))
  // Emits independentes e fail-open → paralelos (evita latência serial no resync).
  const results = await Promise.all(
    toEmit.map((id) =>
      audit
        .emit({
          userId,
          doseInstanceId: id,
          event: 'alarm_scheduled',
          platform: Platform.OS,
          actor: 'system',
          // 054 FR-005 (C-5): modo efetivo na 1ª emissão (o dedupe por id segue intacto — prova 082).
          ...(mode ? { detail: { mode } } : {}),
        })
        .catch(() => ({ ok: false })),
    ),
  )
  // 082 D1 (E-7): marca como emitido SÓ o que o servidor aceitou. Emit falho fica fora do set e
  // reemite no próximo sync — senão a prova nunca chega, o servidor vê "capaz + sem prova" e o push
  // crítico sai sobre o alarme armado. Poda os ids que saíram da janela atual.
  const accepted = toEmit.filter((_, i) => results[i]?.ok === true)
  const persisted = criticalIds.filter((id) => prevSet.has(id) || accepted.includes(id))
  try {
    await AsyncStorage.setItem(SCHEDULED_AUDIT_KEY, JSON.stringify(persisted))
  } catch {
    /* fail-open */
  }
}

// Campos do `data` da notificação (single): tudo string (contrato Notifee). Inclui os
// campos clínicos (036) p/ a tela cheia exibir concentração/dose/ícone contextual.
export function buildSingleAlarmData(it) {
  return {
    protocolId: it.protocolId,
    medicineId: it.medicineId,
    quantityTaken: String(it.dosagePerIntake ?? 1),
    scheduledTime: it.scheduledTime || '',
    dosagePerPill: it.dosagePerPill != null ? String(it.dosagePerPill) : '',
    dosageUnit: it.dosageUnit || '',
    concentrationVolumeMl: it.concentrationVolumeMl != null ? String(it.concentrationVolumeMl) : '',
    intakeUnit: it.intakeUnit || '',
    unitsPerMl: it.unitsPerMl != null ? String(it.unitsPerMl) : '',
    medicineType: it.medicineType || '',
    presentation: it.presentation || '',
    // Auditoria (042 Slice B): o beacon no DELIVERED lê isCritical do data p/ filtrar só dose crítica.
    isCritical: String(it.critical === true),
  }
}

// Entrada de `groupedDoses` (vai serializada em JSON → mantém tipos crus).
function buildGroupedDose(it) {
  return {
    instanceId: it.instanceId,
    medicineName: it.medicineName,
    protocolId: it.protocolId,
    medicineId: it.medicineId,
    // 120 T-A13c: verbo do alarme de 1 dose agrupada ("Essencial: aplicar X").
    presentation: it.presentation ?? null,
    dosagePerIntake: it.dosagePerIntake,
    dosagePerPill: it.dosagePerPill,
    dosageUnit: it.dosageUnit,
    concentrationVolumeMl: it.concentrationVolumeMl,
    intakeUnit: it.intakeUnit,
    unitsPerMl: it.unitsPerMl,
    treatmentPlanName: it.treatmentPlanName,
    scheduledTime: it.scheduledTime,
    toleranceMinutes: it.toleranceMinutes,
    // 067 A2: piso da janela viaja no payload agrupado também (a guarda vale p/ o lote).
    earlyWindowMinutes: it.earlyWindowMinutes,
  }
}

function _filterCriticalAlarmItems(items: any[], nowMs: number) {
  return items
    .filter((it) => it.status === 'pending' && Boolean(it.critical))
    .map((it) => {
      if (it.snoozedUntil == null) return it
      const snoozedTs = typeof it.snoozedUntil === 'number'
        ? it.snoozedUntil
        : Date.parse(it.snoozedUntil)
      return !Number.isNaN(snoozedTs) && snoozedTs > nowMs ? { ...it, snoozeFireAt: snoozedTs } : it
    })
}

async function _scheduleSnoozedAlarms(snoozed: any[]) {
  const attempts = snoozed.length > 0 ? await getSnoozeAttempts() : {}
  for (const it of snoozed) {
    await alarmService.scheduleAlarm({
      doseInstanceId: it.instanceId,
      medicineName: it.medicineName,
      scheduledFor: it.scheduledFor,
      toleranceMinutes: it.toleranceMinutes,
      earlyWindowMinutes: it.earlyWindowMinutes, // 067 A2 (FR-024): o client lê, nunca recalcula
      isCritical: it.critical,
      // Spec 101: âncora no alarme re-armado — o `cancelAll` do resync matou o trigger original, que a
      // levava; sem ela o disparo reconcilia a superfície em `late` em vez de `now`.
      data: { ...buildSingleAlarmData(it), snoozedUntil: String(it.snoozeFireAt), snoozeAttempt: String(attempts[String(it.instanceId)] ?? 1) },
      fireAt: it.snoozeFireAt,
    })
  }
}

/**
 * 082 D2: ids de trigger que o boletim confere contra o que o SO guardou (`String(ts)` no grupo).
 * 120 T-A13d / X-3: só o trigger que o SO vai de fato guardar — `scheduleAlarm` ignora horário
 * passado em silêncio, e o alarme que ACABOU de tocar (dose ainda pendente) entrava como "esperado e
 * não armado": o boletim negativo cortava a prova e o push crítico saía junto do alarme (smoke B
 * 13/11). Soneca já vem filtrada por `snoozeFireAt > now`.
 */
function _expectedTriggerIds(snoozed: any[], groups: Map<number, any[]>, nowMs: number): string[] {
  const ids = snoozed.map((it) => String(it.instanceId))
  for (const [ts, groupItems] of groups.entries()) {
    if (ts <= nowMs) continue
    ids.push(groupItems.length === 1 ? String(groupItems[0].instanceId) : String(ts))
  }
  return ids
}

function _groupItemsByTimestamp(items: any[]) {
  const groups = new Map<number, any[]>()
  for (const it of items.filter((x) => x.snoozeFireAt == null)) {
    const ts = parseISO(it.scheduledFor).getTime()
    if (!groups.has(ts)) {
      groups.set(ts, [])
    }
    groups.get(ts)!.push(it)
  }
  return groups
}

/** Tratamentos ativos não diários com agenda (sem `quando_necessário`): a agenda "Próximas doses" deles é o que o alarme garante primeiro. */
function _sparseProtocolIds(protocols: any): string[] {
  return (Array.isArray(protocols) ? protocols : [])
    .filter((p) => p?.id && p.active !== false && p.frequency && p.frequency !== 'diário' && p.frequency !== 'quando_necessário')
    .map((p) => String(p.id))
}

/** Janela de ocorrências: tudo até o horizonte + as ocorrências distantes dos não diários. @private */
async function _readInstances(repo: any, userId: string, now: Date, sparseIds: string[], step: <T>(p: Promise<T>, what: string) => Promise<T>): Promise<any[]> {
  const horizon = addDays(now, ALARM_HORIZON_DAYS)
  const base = await step<any[]>(repo.getWindow(userId, addDays(now, -LOOK_BACK_DAYS), horizon), 'getWindow')
  if (sparseIds.length === 0) return base
  const far = await step<any[]>(
    repo.getWindow(userId, horizon, addDays(now, SPARSE_LOOK_AHEAD_DAYS), { protocolIds: sparseIds }),
    'getWindow (não diários)'
  )
  const seen = new Set(base.map((i: any) => i?.id))
  return [...base, ...(far ?? []).filter((i: any) => !seen.has(i?.id))]
}

/** Fecha o gap de geração por protocolo ativo; falha de um protocolo não derruba o sync. @private */
async function _ensureInstancesForActive(protocols: any, repo: any, end: Date, tz: any, step: <T>(p: Promise<T>, what: string) => Promise<T>) {
  const active = (Array.isArray(protocols) ? protocols : []).filter((p) => p?.active !== false)
  for (const protocol of active) {
    try {
      await step(ensureInstancesUpTo({ protocol, doseInstanceRepo: repo, ts: end, tz }), 'ensureInstancesUpTo')
    } catch (err: any) {
      if (__DEV__) console.warn('[useAlarmScheduler] ensureInstancesUpTo falhou', protocol?.id, err?.message)
    }
  }
}

/**
 * Reconstrói os alarmes das doses críticas pending dentro do teto da plataforma (`selectAlarmBudget`):
 * próximas ocorrências dos não diários, depois 72 h, depois o resto até o horizonte. Idempotente
 * (cancelAll + re-agenda; ids === doseInstanceId). A prova `alarm_scheduled` sai só do armado nos níveis 1–2.
 * @param {{ userId: string, protocols: Array, tz: string }} ctx
 */
export async function syncAlarms({ userId, protocols, tz, isStale }: any) {
  if (!userId) return
  const step = <T,>(p: Promise<T>, what: string) => withTimeout(p, SYNC_STEP_TIMEOUT_MS, `syncAlarms: ${what} sem resposta`)
  const repo = createDoseInstanceRepository({ client: supabase })
  const now = getRawNow()
  const sparseIds = _sparseProtocolIds(protocols)

  await _ensureInstancesForActive(protocols, repo, addDays(now, ENSURE_AHEAD_DAYS), tz, step)

  const instances = await _readInstances(repo, userId, now, sparseIds, step)
  // Spec 101 C-23: âncora LOCAL da soneca mesclada, como nos bridges. O claim do servidor zera
  // `snoozed_until` até ~1 min ANTES da âncora; um resync nesse intervalo (app aberto pela LA recriada)
  // lia só o banco, via a dose no passado e o `cancelAll` matava o alarme da soneca sem re-armar.
  const rawItems = mergeSnoozeAnchors(
    buildDoseItemsFromInstances(instances, protocols, tz),
    await step(getSnoozeAnchors(now.getTime()), 'getSnoozeAnchors')
  )
  const items = _filterCriticalAlarmItems(rawItems, now.getTime())
  // Leituras lentas: outro sync começou depois deste ⇒ ele é a verdade; este sai sem mexer nos alarmes.
  if (isStale?.()) return

  await alarmService.cancelAll()

  const snoozed = items.filter((it) => it.snoozeFireAt != null)
  await _scheduleSnoozedAlarms(snoozed)

  // Soneca viva ocupa trigger: desconta do teto. Dose fora do teto não é armada NEM vira prova.
  const budgetOpts = { nowMs: now.getTime(), sparseProtocolIds: new Set(sparseIds) }
  const armed = selectAlarmBudget(items.filter((it) => it.snoozeFireAt == null), {
    ...budgetOpts,
    budget: alarmBudgetFor(Platform.OS),
    reserved: snoozed.length,
  })
  const groups = _groupItemsByTimestamp(armed)
  const scheduledIds = _expectedTriggerIds(snoozed, groups, now.getTime())

  for (const [ts, groupItems] of groups.entries()) {
    if (groupItems.length === 1) {
      const it = groupItems[0]
      await alarmService.scheduleAlarm({
        doseInstanceId: it.instanceId,
        medicineName: it.medicineName,
        scheduledFor: it.scheduledFor, // F: instante absoluto
        toleranceMinutes: it.toleranceMinutes, // D: cutoff dinâmico
        earlyWindowMinutes: it.earlyWindowMinutes, // 067 A2 (FR-024): piso da janela
        isCritical: it.critical,
        data: buildSingleAlarmData(it),
      })
    } else {
      // Múltiplos alarmes no mesmo minuto
      const first = groupItems[0]
      const doseInstanceIds = groupItems.map((it) => it.instanceId).join(',')
      const groupedDoses = groupItems.map(buildGroupedDose)
      const maxTolerance = Math.max(...groupItems.map((it) => it.toleranceMinutes ?? 120))
      // 067 A2: no grupo, o piso é o MAIOR dos pisos — espelha o `maxTolerance` acima e mantém a
      // janela do grupo como UNIÃO das janelas individuais. Usar o MENOR barraria um disparo que é
      // legítimo para a dose mais folgada do lote, e a recusa é por lote (FR-005 emendada).
      const maxEarlyWindow = Math.max(...groupItems.map((it) => it.earlyWindowMinutes ?? 120))

      await alarmService.scheduleAlarm({
        doseInstanceId: String(ts),
        medicineName: '', // Nome vazio sinaliza agrupamento no alarme local
        scheduledFor: first.scheduledFor,
        toleranceMinutes: maxTolerance,
        earlyWindowMinutes: maxEarlyWindow,
        isCritical: groupItems.some((it) => it.critical),
        data: {
          isGrouped: 'true',
          doseInstanceIds,
          groupedDoses: JSON.stringify(groupedDoses),
          scheduledTime: first.scheduledTime || '',
        },
      })
    }
  }

  // Auditoria (spec 042): emite `alarm_scheduled` uma vez por ocorrência crítica agendada, com os
  // instanceIds reais (não o id sintético do grupo). Só soneca + armados que um teto menor no próximo
  // sync não expulsa (`selectAlarmProofs`): prova não se revoga. Fail-open TOTAL.
  await _emitScheduledAudit([...snoozed, ...selectAlarmProofs(armed, budgetOpts)], userId, scheduledIds)
  // 062 D-3: apaga os canais Android legados. SÓ aqui — depois de cancelAll + re-agendamento no canal
  // vigente, nenhum trigger da versão antiga sobrou (RC3 E-1; soneca/nag headless não passam por aqui).
  // Fail-open total: limpeza de canal jamais pode quebrar o agendamento.
  try {
    await alarmService.migrateLegacyAlarmChannels()
  } catch (err) {
    if (__DEV__) console.warn('[useAlarmScheduler] migração de canais falhou (fail-open)', err?.message)
  }
}

/**
 * Sync imediato e aguardável (128 C-8): o salvamento espera este antes do toast. Entra na mesma
 * contagem de geração do hook — um sync do efeito que começar depois torna este obsoleto, e vice-versa.
 */
export async function runAlarmSyncNow({ isAlarmEnabled, userId, protocols, tz }: any) {
  const gen = ++syncGeneration
  if (!isAlarmEnabled || !userId) {
    await alarmService.cancelAll()
    return
  }
  await syncAlarms({ userId, protocols, tz, isStale: () => gen !== syncGeneration })
}

/**
 * Hook: mantém os alarmes em dia enquanto ligado. Re-sincroniza quando muda o
 * estado relevante (toggle, protocolos). Para mutações pontuais de protocolo,
 * chame `syncAlarms()` imperativamente após o write (insumo E).
 * @param {{ isAlarmEnabled: boolean, userId: string, protocols: Array, tz: string }} params
 */
export function useAlarmScheduler({ isAlarmEnabled, userId, protocols, tz }) {
  useEffect(() => {
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | null = null

    async function run(isRetry = false) {
      const gen = ++syncGeneration
      try {
        if (!isAlarmEnabled || !userId) {
          await alarmService.cancelAll() // OFF → limpa tudo
          return
        }
        if (cancelled) return // efeito re-disparou durante o await → aborta
        await syncAlarms({ userId, protocols, tz, isStale: () => cancelled || gen !== syncGeneration })
      } catch (err) {
        if (__DEV__) console.warn('[useAlarmScheduler] sync falhou', err?.message)
        // 1 nova tentativa: quem salva e sai do app não volta para disparar outro sync antes da dose.
        if (!isRetry && !cancelled) retryTimer = setTimeout(() => void run(true), SYNC_RETRY_MS)
      }
    }

    run()
    return () => {
      cancelled = true
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [isAlarmEnabled, userId, protocols, tz])
}
