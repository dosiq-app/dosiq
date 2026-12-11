import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const queue: Array<{ data?: unknown; count?: number; error: unknown }> = [];

const { mockSupabase } = vi.hoisted(() => {
  const m: Record<string, unknown> = {};
  for (const k of ['from', 'select', 'eq', 'gte', 'lt', 'order', 'range']) m[k] = vi.fn(() => m);
  m.then = vi.fn((onFulfilled) => Promise.resolve(queue.shift() ?? { data: [], error: null }).then(onFulfilled));
  return { mockSupabase: m as Record<string, ReturnType<typeof vi.fn>> };
});

vi.mock('../../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../doseInstanceScheduler.js', () => ({ sweepMissedInstances: vi.fn(() => Promise.resolve(0)) }));
vi.mock('../../services/notificationDeduplicator.js', () => ({ shouldSendNotification: vi.fn(() => Promise.resolve(true)) }));

import { buildMonthlyReportData, buildWeeklyAdherenceData } from '../_adherenceHelpers.js';

const push = (data: unknown, error: unknown = null) => queue.push({ data, error });
const DAY = 24 * 60 * 60 * 1000;
// Domingo 06/12/2026 09:00 SP
const NOW = Date.parse('2026-12-06T12:00:00Z');

/** Dose diária às 20:00 SP, `daysAgo` dias atrás, tomada `devMin` minutos depois (null ⇒ missed). */
function row(daysAgo: number, devMin: number | null, over: Record<string, unknown> = {}) {
  const sched = Date.parse('2026-12-05T23:00:00Z') - (daysAgo - 1) * DAY;
  return {
    protocol_id: 'p1',
    medicine_id: 'm1',
    scheduled_for: new Date(sched).toISOString(),
    tolerance_minutes: 30,
    status: devMin === null ? 'missed' : 'taken',
    medicine: { name: 'Losartana' },
    log: devMin === null ? null : { taken_at: new Date(sched + devMin * 60000).toISOString() },
    ...over,
  };
}

const DAILY = [{ id: 'p1', frequency: 'diário', interval_days: null, weekdays: null }];

beforeEach(() => {
  queue.length = 0;
});
afterEach(() => {
  vi.clearAllMocks();
  vi.clearAllTimers();
});

describe('buildWeeklyAdherenceData', () => {
  it('H: tomadas ~1h45 depois em 28 d ⇒ horário proposto e treatment-detail pré-preenchido', async () => {
    push(DAILY);
    push(Array.from({ length: 20 }, (_, i) => row(i + 1, 105)));
    push([]); // notification_log: sem H recente
    const data = await buildWeeklyAdherenceData('u1', 'Ana', 'America/Sao_Paulo', NOW);
    expect(data).toMatchObject({
      title: 'Revisar: horário de Losartana',
      body: 'Nas últimas 4 semanas você registrou por volta de 21:45. Quer ajustar o horário?',
      navigation: { screen: 'treatment-detail', params: { protocolId: 'p1', proposedTime: '21:45', scheduleTime: '20:00' } },
      protocolId: 'p1',
      scheduleTime: '20:00',
      appGate: { minAppVersion: '0.35.1', legacy: { pushBody: expect.stringContaining('Quer revisar o horário?') } },
    });
  });

  it('rótulo do semanal = nome atual do tratamento (editado), não o remédio da dose', async () => {
    push([{ ...DAILY[0], name: 'Losartana noite' }]);
    push([1, 2, 3, 4, 5, 6, 7].map((d) => row(d, d <= 4 ? null : 0)));
    push([]);
    const data = await buildWeeklyAdherenceData('u1', null, 'America/Sao_Paulo', NOW);
    expect(data).toMatchObject({
      title: 'Revisar: Losartana noite nesta semana',
      body: '4 de 7 doses de Losartana noite ficaram sem registro. Quer revisar o horário?',
    });
  });

  it('H suprimido por 28 d ⇒ cai para L; sem L ⇒ nada', async () => {
    push(DAILY);
    push(Array.from({ length: 20 }, (_, i) => row(i + 1, 105)));
    push([{ protocol_id: 'p1', provider_metadata: { schedule_time: '20:00' } }]);
    expect(await buildWeeklyAdherenceData('u1', null, 'America/Sao_Paulo', NOW)).toBeNull();
  });

  it('L: 4 de 7 sem registro na semana ⇒ insight de lacuna, editor sem valor sugerido', async () => {
    push(DAILY);
    push([1, 2, 3, 4, 5, 6, 7].map((d) => row(d, d <= 4 ? null : 0)));
    push([]);
    const data = await buildWeeklyAdherenceData('u1', null, 'America/Sao_Paulo', NOW);
    expect(data).toMatchObject({
      title: 'Revisar: Losartana nesta semana',
      navigation: { screen: 'treatment-detail', params: { protocolId: 'p1' } },
    });
    expect(data?.appGate).toEqual({ minAppVersion: '0.35.1', legacy: { navigation: { screen: 'today', params: {} } } });
  });

  it('erro ao ler a supressão ⇒ não arrisca repetir H', async () => {
    push(DAILY);
    push(Array.from({ length: 20 }, (_, i) => row(i + 1, 105)));
    push(null, { message: 'boom' });
    expect(await buildWeeklyAdherenceData('u1', null, 'America/Sao_Paulo', NOW)).toBeNull();
  });

  it('só tratamento semanal ⇒ sem insight semanal', async () => {
    push([{ id: 'p1', frequency: 'semanal', interval_days: null, weekdays: [0] }]);
    expect(await buildWeeklyAdherenceData('u1', null, 'America/Sao_Paulo', NOW)).toBeNull();
    expect(mockSupabase.from).not.toHaveBeenCalledWith('dose_instances');
  });
});

describe('buildMonthlyReportData', () => {
  const DEC1 = Date.parse('2026-12-01T12:00:00Z');

  it('M2: contagem do mês anterior (pulada fora do denominador) + medidas; ClinicalReport', async () => {
    push(DAILY);
    push([row(10, 0), row(11, 0), row(12, null), { ...row(13, 0), status: 'skipped_user' }]);
    queue.push({ count: 4, error: null });
    const data = await buildMonthlyReportData('u1', null, 'America/Sao_Paulo', DEC1);
    expect(data).toMatchObject({
      title: 'Resumo de novembro',
      body: '2 de 3 doses e 4 medidas registradas. Relatório pronto para compartilhar com quem te acompanha.',
      navigation: { screen: 'clinical-report', params: { days: 30 } },
      appGate: { legacy: { navigation: { screen: 'history', params: {} } } },
    });
  });

  it('M3: só tratamentos ≥ 15 d ⇒ nada', async () => {
    push([{ id: 'p1', frequency: 'intervalo_dias', interval_days: 28, weekdays: null }]);
    expect(await buildMonthlyReportData('u1', null, 'America/Sao_Paulo', DEC1)).toBeNull();
  });

  it('erro ao ler tratamentos ⇒ não envia', async () => {
    push(null, { message: 'boom' });
    expect(await buildMonthlyReportData('u1', null, 'America/Sao_Paulo', DEC1)).toBeNull();
  });
});
