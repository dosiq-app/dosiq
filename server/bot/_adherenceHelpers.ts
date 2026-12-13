import { supabase } from '../services/supabase.js';
import { createLogger } from '../bot/logger.js';
import { shouldSendNotification } from '../services/notificationDeduplicator.js';
import { getCurrentDatePartsInTimezone } from '../utils/dateUtils.js';
import { resolveUserTimezone } from '../utils/timezone.js';
import {
  buildReportCopy,
  instantToIso,
  detectConcentratedGaps,
  detectTimingShift,
  localReportWindows,
  localTimeOfDay,
  reportEligibility,
  timingKey,
  TIMING_SUPPRESSION_DAYS,
  type ReportDose,
  type ReportWindow,
} from '@dosiq/core';
import { sweepMissedInstances } from './doseInstanceScheduler.js';
import { REPORTS_MIN_APP_VERSION } from './_appGates.js';

const logger = createLogger('AdherenceHelpers');
const ADHERENCE_REPORT_TIME = '09:00';
const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

export { REPORTS_MIN_APP_VERSION } from './_appGates.js';

const PAGE_SIZE = 1000;
type Navigation = { screen: string; params: Record<string, unknown> };
const LEGACY_HOME: Navigation = { screen: 'today', params: {} };
const MS_PER_DAY = 24 * 60 * 60 * 1000;


// `type` (não `interface`): o registro de builders da outbox exige `Record<string, unknown>`.
export type ReportPushData = {
  title: string;
  body: string;
  navigation: Navigation;
  /** Ausente ⇒ todo aparelho recebe igual. */
  appGate?: { minAppVersion: string; legacy: { pushBody?: string; navigation?: Navigation } | null };
  protocolId?: string;
  /** Par protocolo × horário do insight H — chave da supressão de 28 dias. */
  scheduleTime?: string;
};

// ===========================================================================================
// Varredura pré-relatório
// ===========================================================================================

const REPORT_SWEEP_TTL_MS = 5 * 60 * 1000;
let lastReportSweepAt = Number.NEGATIVE_INFINITY;
let reportSweepInFlight: Promise<void> | null = null;

/**
 * Varredura de `missed` antes de medir um relatório (AC-2.5): sem ela, uma dose de ontem cuja
 * tolerância passou seguiria `pending` e sairia do denominador. Os relatórios saem pela outbox, um
 * builder por linha — por isso roda no máximo 1× a cada 5 min por instância (e uma só em voo).
 * Best-effort: falha loga e o relatório segue.
 */
export async function sweepBeforeReport(): Promise<void> {
  if (reportSweepInFlight) return reportSweepInFlight;
  // Relógio que voltou (ajuste de NTP) não deve congelar a varredura: só pula dentro da janela à frente.
  const sinceLast = Date.now() - lastReportSweepAt;
  if (sinceLast >= 0 && sinceLast < REPORT_SWEEP_TTL_MS) return;
  reportSweepInFlight = (async () => {
    try {
      await sweepMissedInstances();
    } catch (sweepErr) {
      logger.error('Falha no sweep pré-relatório (segue best-effort)', sweepErr);
    } finally {
      // Conta a TENTATIVA, não o sucesso: com o banco fora, o drain não repete a varredura por linha.
      lastReportSweepAt = Date.now();
      reportSweepInFlight = null;
    }
  })();
  return reportSweepInFlight;
}

// ===========================================================================================
// Leitura
// ===========================================================================================

/** Tratamentos ativos (cadência) ou null em erro — erro não envia relatório. */
async function _loadActiveProtocols(userId: string) {
  const { data, error } = await supabase
    .from('protocols')
    .select('id, name, frequency, interval_days, weekdays')
    .eq('user_id', userId)
    .eq('active', true);
  if (error) {
    logger.error('Falha ao ler tratamentos para relatório', error, { userId });
    return null;
  }
  return data ?? [];
}

/**
 * Doses da janela com o horário real da tomada. Identidade do remédio pela própria instância
 * (`dose_instances.medicine_id`, R-299); paginado (AP-186).
 */
async function _loadDoses(userId: string, window: ReportWindow, timeZone: string): Promise<ReportDose[] | null> {
  const doses: ReportDose[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('dose_instances')
      .select('protocol_id, medicine_id, scheduled_for, tolerance_minutes, status, medicine:medicines(name), log:medicine_logs!dose_instances_medicine_log_id_fkey(taken_at)')
      .eq('user_id', userId)
      .gte('scheduled_for', instantToIso(window.startMs))
      .lt('scheduled_for', instantToIso(window.endMs))
      .order('scheduled_for', { ascending: true })
      // Desempate estável: sem ele, doses no mesmo instante podem pular ou repetir entre páginas.
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      logger.error('Falha ao ler doses para relatório', error, { userId });
      return null;
    }
    for (const row of (data ?? []) as any[]) {
      const scheduledForMs = Date.parse(row.scheduled_for);
      const takenAt = row.log?.taken_at ? Date.parse(row.log.taken_at) : null;
      doses.push({
        protocolId: row.protocol_id ?? null,
        medicineId: row.medicine_id ?? null,
        medicineName: row.medicine?.name ?? 'Medicamento',
        scheduleTime: localTimeOfDay(scheduledForMs, timeZone),
        scheduledForMs,
        toleranceMinutes: typeof row.tolerance_minutes === 'number' ? row.tolerance_minutes : null,
        status: row.status,
        takenAtMs: Number.isFinite(takenAt) ? takenAt : null,
      });
    }
    if (!data || data.length < PAGE_SIZE) return doses;
  }
}

/** Pares protocolo × horário que já receberam H nos últimos 28 dias. */
async function _loadTimingSuppression(userId: string, nowMs: number): Promise<Set<string>> {
  const since = instantToIso(nowMs - TIMING_SUPPRESSION_DAYS * MS_PER_DAY);
  const { data, error } = await supabase
    .from('notification_log')
    .select('protocol_id, provider_metadata')
    .eq('user_id', userId)
    .eq('notification_type', 'weekly_adherence')
    .gte('sent_at', since);
  if (error) {
    // Sem saber o que já foi enviado, não repete H: trata tudo como suprimido.
    logger.error('Falha ao ler supressão do insight de horário', error, { userId });
    return new Set(['*']);
  }
  const keys = new Set<string>();
  for (const row of (data ?? []) as any[]) {
    const time = row.provider_metadata?.schedule_time;
    if (row.protocol_id && typeof time === 'string') keys.add(timingKey(row.protocol_id, time));
  }
  return keys;
}

async function _countMeasures(userId: string, window: ReportWindow): Promise<number> {
  const { count, error } = await supabase
    .from('biomarkers_log')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('measured_at', instantToIso(window.startMs))
    .lt('measured_at', instantToIso(window.endMs));
  return error ? 0 : count ?? 0;
}

// ===========================================================================================
// Builders — fonte única dos relatórios (outbox e jobs diretos). `null` ⇒ não envia.
// ===========================================================================================

// daily_adherence → payload kind 'adherence_report'. Só com dose sem registro ontem.
export async function buildDailyAdherenceData(
  userId: string,
  displayName?: string | null,
  timeZone?: string | null,
  now: number = Date.now()
): Promise<ReportPushData | null> {
  const protocols = await _loadActiveProtocols(userId);
  if (!protocols || !reportEligibility(protocols).daily) return null;
  await sweepBeforeReport();

  const tz = timeZone || DEFAULT_TIMEZONE;
  const windows = localReportWindows(now, tz);
  const doses = await _loadDoses(userId, windows.yesterday, tz);
  if (!doses) return null;
  const missed = doses.filter((d) => d.status === 'missed');
  const copy = buildReportCopy({ kind: 'daily', missed });
  if (!copy) return null;

  return {
    ...copy,
    navigation: { screen: 'history', params: { date: windows.yesterday.firstDay } },
    // App antigo abre o Histórico no dia atual (sem `date`); a edição do registro já corrige missed → taken.
    appGate: { minAppVersion: REPORTS_MIN_APP_VERSION, legacy: { navigation: { screen: 'history', params: {} } } },
  };
}

// weekly_adherence → insight semanal: H (28 d) tem precedência sobre L (7 d); sem gatilho, nada.
export async function buildWeeklyAdherenceData(
  userId: string,
  displayName?: string | null,
  timeZone?: string | null,
  now: number = Date.now()
): Promise<ReportPushData | null> {
  const protocols = await _loadActiveProtocols(userId);
  if (!protocols || !reportEligibility(protocols).weekly) return null;
  await sweepBeforeReport();

  const tz = timeZone || DEFAULT_TIMEZONE;
  const windows = localReportWindows(now, tz);
  const doses28 = await _loadDoses(userId, windows.last28Days, tz);
  if (!doses28) return null;

  // O semanal fala do tratamento como ele está hoje (o toque abre o detalhe dele): o rótulo é o nome
  // atual do tratamento, não o remédio da dose — dois tratamentos do mesmo remédio se distinguem.
  const treatmentName = (protocolId: string | null, fallback: string) =>
    protocols.find((p) => p.id === protocolId)?.name?.trim() || fallback;

  const suppressed = await _loadTimingSuppression(userId, now);
  const detected = suppressed.has('*') ? null : detectTimingShift(doses28, suppressed);
  const shift = detected ? { ...detected, medicineName: treatmentName(detected.protocolId, detected.medicineName) } : null;
  if (shift) {
    const copy = buildReportCopy({ kind: 'weekly_timing', shift, canPrefill: true });
    const legacy = buildReportCopy({ kind: 'weekly_timing', shift, canPrefill: false });
    if (!copy || !legacy) return null;
    return {
      ...copy,
      navigation: {
        screen: 'treatment-detail',
        params: { protocolId: shift.protocolId, proposedTime: shift.proposedTime, scheduleTime: shift.scheduleTime },
      },
      // App antigo só abre o detalhe do tratamento com `supply` (aviso de compra): vai para o Hoje.
      appGate: { minAppVersion: REPORTS_MIN_APP_VERSION, legacy: { pushBody: legacy.body, navigation: LEGACY_HOME } },
      protocolId: shift.protocolId,
      scheduleTime: shift.scheduleTime,
    };
  }

  const doses7 = doses28.filter((d) => d.scheduledForMs >= windows.last7Days.startMs);
  const detectedGaps = detectConcentratedGaps(doses7);
  if (!detectedGaps) return null;
  const gaps =
    detectedGaps.kind === 'medicine'
      ? { ...detectedGaps, medicineName: treatmentName(detectedGaps.protocolId, detectedGaps.medicineName) }
      : detectedGaps;
  const copy = buildReportCopy({ kind: 'weekly_gaps', gaps });
  if (!copy) return null;
  return {
    ...copy,
    navigation: gaps.protocolId
      ? { screen: 'treatment-detail', params: { protocolId: gaps.protocolId } }
      : { screen: 'history', params: {} },
    appGate: { minAppVersion: REPORTS_MIN_APP_VERSION, legacy: { navigation: LEGACY_HOME } },
    ...(gaps.protocolId ? { protocolId: gaps.protocolId } : {}),
  };
}

// monthly_report → contagem do mês anterior; só com tratamento de cadência < 15 d.
export async function buildMonthlyReportData(
  userId: string,
  displayName?: string | null,
  timeZone?: string | null,
  now: number = Date.now()
): Promise<ReportPushData | null> {
  const protocols = await _loadActiveProtocols(userId);
  if (!protocols || !reportEligibility(protocols).monthly) return null;
  await sweepBeforeReport();

  const tz = timeZone || DEFAULT_TIMEZONE;
  const { previousMonth } = localReportWindows(now, tz);
  const doses = await _loadDoses(userId, previousMonth, tz);
  if (!doses) return null;
  const taken = doses.filter((d) => d.status === 'taken').length;
  const due = taken + doses.filter((d) => d.status === 'missed').length;
  const measures = due > 0 ? await _countMeasures(userId, previousMonth) : 0;
  const copy = buildReportCopy({ kind: 'monthly', monthKey: previousMonth.monthKey, taken, due, measures });
  if (!copy) return null;

  return {
    ...copy,
    navigation: { screen: 'clinical-report', params: { days: 30 } },
    appGate: { minAppVersion: REPORTS_MIN_APP_VERSION, legacy: { navigation: { screen: 'history', params: {} } } },
  };
}

// ===========================================================================================
// Jobs diretos (kinds fora da outbox) — chamam os mesmos builders.
// ===========================================================================================

type SettingsRow = { user_id: string; timezone?: string | null; display_name?: string | null };

async function _loadSettings(): Promise<SettingsRow[]> {
  const { data, error } = await supabase.from('user_settings').select('user_id, timezone, display_name');
  if (error) throw error;
  return (data ?? []) as SettingsRow[];
}

/** Diário: 09:00 local; no domingo cede ao semanal e no dia 1 ao mensal (PO 2026-06-15). */
export async function runDailyAdherenceReportViaDispatcher(dispatcher, correlationId) {
  try {
    for (const user of await _loadSettings()) {
      try {
        const tz = resolveUserTimezone(user.timezone, { userId: user.user_id });
        const { hhmm, weekday, dayOfMonth } = getCurrentDatePartsInTimezone(tz);
        if (hhmm !== ADHERENCE_REPORT_TIME || dayOfMonth === 1 || weekday === 0) continue;
        if (!(await shouldSendNotification(user.user_id, null, 'adherence_report'))) continue;
        const data = await buildDailyAdherenceData(user.user_id, user.display_name, tz);
        if (!data) continue;
        await dispatcher.dispatch({
          userId: user.user_id,
          kind: 'adherence_report',
          data,
          context: { correlationId, jobType: 'adherence_report' },
        });
      } catch (err) {
        logger.error('Erro no relatório diário do usuário', err, { userId: user.user_id, correlationId });
      }
    }
  } catch (error) {
    logger.error('Error in runDailyAdherenceReportViaDispatcher', error, { correlationId });
  }
}

/** Semanal: domingo 09:00 local; no dia 1 cede ao mensal. */
export async function checkAdherenceReportsViaDispatcher(dispatcher, correlationId) {
  try {
    for (const user of await _loadSettings()) {
      try {
        const tz = resolveUserTimezone(user.timezone, { userId: user.user_id });
        const { hhmm, weekday, dayOfMonth } = getCurrentDatePartsInTimezone(tz);
        if (weekday !== 0 || hhmm !== ADHERENCE_REPORT_TIME || dayOfMonth === 1) continue;
        if (!(await shouldSendNotification(user.user_id, null, 'weekly_adherence'))) continue;
        const data = await buildWeeklyAdherenceData(user.user_id, user.display_name, tz);
        if (!data) continue;
        await dispatcher.dispatch({
          userId: user.user_id,
          kind: 'weekly_adherence',
          data,
          context: { correlationId, jobType: 'weekly_adherence_report' },
        });
      } catch (err) {
        logger.error('Erro no insight semanal do usuário', err, { userId: user.user_id, correlationId });
      }
    }
  } catch (err) {
    logger.error('Erro em checkAdherenceReportsViaDispatcher', err, { correlationId });
  }
}

/** Mensal: dia 1, 09:00 local. */
export async function checkMonthlyReportViaDispatcher(dispatcher, correlationId) {
  try {
    for (const user of await _loadSettings()) {
      try {
        const tz = resolveUserTimezone(user.timezone, { userId: user.user_id });
        const { hhmm, dayOfMonth } = getCurrentDatePartsInTimezone(tz);
        if (dayOfMonth !== 1 || hhmm !== ADHERENCE_REPORT_TIME) continue;
        if (!(await shouldSendNotification(user.user_id, null, 'monthly_report'))) continue;
        const data = await buildMonthlyReportData(user.user_id, user.display_name, tz);
        if (!data) continue;
        await dispatcher.dispatch({
          userId: user.user_id,
          kind: 'monthly_report',
          data,
          context: { correlationId, jobType: 'monthly_report' },
        });
      } catch (err) {
        logger.error('Erro no relatório mensal do usuário', err, { userId: user.user_id, correlationId });
      }
    }
  } catch (err) {
    logger.error('Erro em checkMonthlyReportViaDispatcher', err, { correlationId });
  }
}
