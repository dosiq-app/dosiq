import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { 
  runDailyDigest, 
  runDailyAdherenceReport, 
  checkStockAlerts,
  sendDLQDigest
} from '../tasks.js';
import { buildDailyAdherenceData } from '../_adherenceHelpers.js';
import { sweepMissedInstances } from '../doseInstanceScheduler.js';

// Setup de variáveis de controle de tempo mockado global para simplificar dateUtils
globalThis.__mockTime = '09:00';
globalThis.__mockWeekday = 0;
globalThis.__mockDayOfMonth = 1;

vi.mock('../../utils/dateUtils.js', async (importOriginal) => {
  const actual = await importOriginal() as object;
  return {
    ...actual,
    getCurrentTimeInTimezone: vi.fn(() => {
      return globalThis.__mockTime;
    }),
    getCurrentDatePartsInTimezone: vi.fn(() => {
      return {
        hhmm: globalThis.__mockTime,
        weekday: globalThis.__mockWeekday,
        dayOfMonth: globalThis.__mockDayOfMonth
      };
    })
  };
});

const mockDataQueue = [];

const { mockSupabase } = vi.hoisted(() => {
  const m = {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    // 050 US4: predicado de vigência do select de protocols (.is(paused_at, null)).
    is: vi.fn().mockReturnThis(),
    single: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    // 050 PR 1b: a varredura de estoque passou a paginar (AP-186) — a cadeia ganhou .range().
    range: vi.fn().mockReturnThis(),
    contains: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    // Supabase queries are thenables
    then: vi.fn((onFulfilled) => {
      const result = mockDataQueue.shift() || { data: [], error: null };
      return Promise.resolve(result).then(onFulfilled);
    }),
  };
  return { mockSupabase: m };
});

vi.mock('../../services/supabase.js', () => ({
  supabase: mockSupabase
}));

vi.mock('../doseInstanceScheduler.js', () => ({
  sweepMissedInstances: vi.fn(() => Promise.resolve(0)),
  generateDoseInstances: vi.fn(() => Promise.resolve({ processed: 0, generated: 0 })),
  cleanupPausedProtocols: vi.fn(() => Promise.resolve({ cleaned: 0 }))
}));

// Helper to set mock results in order
const setMockData = (data, error = null) => {
  mockDataQueue.push({ data, error });
};

// Helper to set count results in order (for doseInstanceRepo.countByStatus)
const setMockCount = (count) => {
  mockDataQueue.push({ count, error: null });
};

vi.mock('../../bot/logger.js', () => ({
  createLogger: () => ({
    info: vi.fn(console.log),
    error: vi.fn((msg, err, ctx) => console.error(msg, err, ctx)),
    warn: vi.fn(console.warn),
    debug: vi.fn(console.log),
  }),
}));

vi.mock('../../services/notificationDeduplicator.js', () => ({
  shouldSendNotification: vi.fn(() => Promise.resolve(true)),
  shouldSendGroupedNotification: vi.fn(() => Promise.resolve(true)),
}));

describe('Tasks Service - Wave 11 Refactor & Phase 3', () => {
  let mockDispatcher;

  beforeEach(() => {
    vi.clearAllMocks();
    mockDataQueue.length = 0;
    mockDispatcher = {
      dispatch: vi.fn(() => Promise.resolve({ success: true })),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('runDailyDigest', () => {
    it('should correctly build the Morning Planner message', async () => {
      globalThis.__mockTime = '08:00';
      globalThis.__mockWeekday = 1; // Segunda-feira

      // 1. Mock user settings (notification_mode = digest_morning)
      setMockData([{ user_id: 'user1', display_name: 'Test User', digest_time: '08:00', timezone: 'America/Sao_Paulo', notification_mode: 'digest_morning' }]);

      // 2. Mock active protocols for the user
      setMockData([
        { 
          user_id: 'user1', 
          name: 'Med 1', 
          time_schedule: ['08:00', '20:00'], 
          medicine: { name: 'Aspirina', dosage_unit: 'pill' },
          dosage_per_intake: 1,
          frequency: 'diário',
          active: true
        }
      ]);

      await runDailyDigest({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      expect(mockDispatcher.dispatch).toHaveBeenCalledWith({
        userId: 'user1',
        kind: 'daily_digest',
        data: expect.objectContaining({
          firstName: 'Test User',
          hour: 8,
          pendingCount: 2,
          medicines: expect.arrayContaining([
            expect.objectContaining({ name: 'Aspirina', time: '08:00' }),
            expect.objectContaining({ name: 'Aspirina', time: '20:00' })
          ])
        }),
        context: expect.objectContaining({
          correlationId: 'test-corr'
        })
      });
    });
  });

  describe('runDailyAdherenceReport', () => {
    it('envia o diário só com dose sem registro ontem, com destino no Histórico em ontem', async () => {
      globalThis.__mockTime = '09:00';
      globalThis.__mockWeekday = 3; // Quarta — dia comum (sem overlap semanal/mensal)
      globalThis.__mockDayOfMonth = 15;
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

      setMockData([{ user_id: 'user1', display_name: 'Ana Souza', timezone: 'America/Sao_Paulo' }]);
      setMockData([{ id: 'p1', frequency: 'diário', interval_days: null, weekdays: null }]);
      setMockData([
        { protocol_id: 'p1', medicine_id: 'm1', scheduled_for: '2026-12-01T11:00:00Z', tolerance_minutes: 60, status: 'taken', medicine: { name: 'Losartana' }, log: { taken_at: '2026-12-01T11:05:00Z' } },
        { protocol_id: 'p1', medicine_id: 'm1', scheduled_for: '2026-12-01T23:00:00Z', tolerance_minutes: 60, status: 'missed', medicine: { name: 'Losartana' }, log: null },
      ]);

      await runDailyAdherenceReport({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      expect(mockDispatcher.dispatch).toHaveBeenCalledWith({
        userId: 'user1',
        kind: 'adherence_report',
        data: expect.objectContaining({
          title: 'Revisar: 1 dose de ontem',
          body: 'Losartana, 20:00, sem registro. Toque para revisar.',
          navigation: { screen: 'history', params: { date: '2026-12-01' } },
          appGate: { minAppVersion: '0.35.1', legacy: { navigation: { screen: 'history', params: {} } } },
        }),
        context: expect.objectContaining({ correlationId: 'test-corr', jobType: 'adherence_report' }),
      });
      vi.useRealTimers();
    });

    it('ontem sem dose sem registro ⇒ não envia (D5)', async () => {
      globalThis.__mockTime = '09:00';
      globalThis.__mockWeekday = 3;
      globalThis.__mockDayOfMonth = 15;

      setMockData([{ user_id: 'user1', display_name: null, timezone: 'America/Sao_Paulo' }]);
      setMockData([{ id: 'p1', frequency: 'diário', interval_days: null, weekdays: null }]);
      setMockData([{ protocol_id: 'p1', medicine_id: 'm1', scheduled_for: '2026-12-15T11:00:00Z', tolerance_minutes: 60, status: 'taken', medicine: { name: 'Losartana' }, log: null }]);

      await runDailyAdherenceReport({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      expect(mockDispatcher.dispatch).not.toHaveBeenCalled();
    });

    it('só tratamento semanal ⇒ sem diário (cadência ≥ 7 d)', async () => {
      globalThis.__mockTime = '09:00';
      globalThis.__mockWeekday = 3;
      globalThis.__mockDayOfMonth = 15;

      setMockData([{ user_id: 'user1', display_name: null, timezone: 'America/Sao_Paulo' }]);
      setMockData([{ id: 'p1', frequency: 'semanal', interval_days: null, weekdays: [3] }]);

      await runDailyAdherenceReport({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      expect(mockDispatcher.dispatch).not.toHaveBeenCalled();
      expect(mockSupabase.from).not.toHaveBeenCalledWith('dose_instances');
    });

    // Supressão hierárquica de overlap (decisão PO 2026-06-15): mensal > semanal > diário.
    it('suprime o relatório diário no domingo (cede ao semanal)', async () => {
      globalThis.__mockTime = '09:00';
      globalThis.__mockWeekday = 0; // Domingo
      globalThis.__mockDayOfMonth = 15;

      setMockData([{ user_id: 'user1', display_name: 'Test User', timezone: 'America/Sao_Paulo', notification_mode: 'active' }]);

      await runDailyAdherenceReport({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      expect(mockDispatcher.dispatch).not.toHaveBeenCalled();
    });

    it('suprime o relatório diário no dia 1 (cede ao mensal)', async () => {
      globalThis.__mockTime = '09:00';
      globalThis.__mockWeekday = 3; // Quarta
      globalThis.__mockDayOfMonth = 1;

      setMockData([{ user_id: 'user1', display_name: 'Test User', timezone: 'America/Sao_Paulo', notification_mode: 'active' }]);

      await runDailyAdherenceReport({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      expect(mockDispatcher.dispatch).not.toHaveBeenCalled();
    });
  });

  describe('checkStockAlerts', () => {
    it('should provide predictive stock alerts (days remaining)', async () => {
      // 1. Mock user settings
      setMockData([{ user_id: 'user1', timezone: 'America/Sao_Paulo' }]);

      // 2. Mock active protocols
      setMockData([
        { user_id: 'user1', medicine_id: 'med1', time_schedule: ['08:00', '20:00'], dosage_per_intake: 1, frequency: 'diário', active: true }
      ]);

      // 3. Mock stock
      setMockData([
        { user_id: 'user1', medicine_id: 'med1', quantity: 10, medicine: { name: 'Aspirina' } }
      ]);

      await checkStockAlerts({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      // Daily consumption = 2. Stock = 10. Days remaining = 5.
      expect(mockDispatcher.dispatch).toHaveBeenCalledWith({
        userId: 'user1',
        kind: 'stock_alert',
        data: expect.objectContaining({
          medicineName: 'Aspirina',
          remaining: 10,
          daysRemaining: 5
        }),
        context: expect.objectContaining({
          correlationId: 'test-corr',
          jobType: 'stock_alert_dispatcher'
        })
      });
    });

    // 012 B4 / FR-013c (ADR-067): líquido em UI não pode contar ml÷UI cru.
    it('não dispara alerta para insulina líquida com runway real alto (FR-013c)', async () => {
      setMockData([{ user_id: 'user1', timezone: 'America/Sao_Paulo' }]);
      // Lantus U-100: 10 UI/dia, 1x/dia, diário.
      setMockData([
        { user_id: 'user1', medicine_id: 'med1', time_schedule: ['22:00'], dosage_per_intake: 10, intake_unit: 'UI', frequency: 'diário', active: true }
      ]);
      // Saldo 5,3 ml; densidade U-100 (units_per_ml=100) → 10 UI = 0,10 ml/dia → 53 dias.
      setMockData([
        { user_id: 'user1', medicine_id: 'med1', quantity: 5.3, medicine: { name: 'Lantus', dosage_unit: 'ui/ml', units_per_ml: 100, dosage_per_pill: null } }
      ]);

      await checkStockAlerts({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      // Antes: floor(5,3 ÷ 10 UI) = 0 dias → alerta crítico falso. Agora: 53 dias → silêncio.
      expect(mockDispatcher.dispatch).not.toHaveBeenCalled();
    });

    it('dispara para líquido realmente baixo exibindo DOSES (não ml cru)', async () => {
      setMockData([{ user_id: 'user1', timezone: 'America/Sao_Paulo' }]);
      // 25 UI/dia, density U-100 → 0,25 ml/dia (exato em binário; sem armadilha de float).
      setMockData([
        { user_id: 'user1', medicine_id: 'med1', time_schedule: ['22:00'], dosage_per_intake: 25, intake_unit: 'UI', frequency: 'diário', active: true }
      ]);
      // Saldo 1,25 ml → 0,25 ml/dia → 5 dias; doses restantes = floor(1,25 ÷ 0,25) = 5.
      setMockData([
        { user_id: 'user1', medicine_id: 'med1', quantity: 1.25, medicine: { name: 'Lantus', dosage_unit: 'ui/ml', units_per_ml: 100, dosage_per_pill: null } }
      ]);

      await checkStockAlerts({}, { correlationId: 'test-corr', notificationDispatcher: mockDispatcher });

      expect(mockDispatcher.dispatch).toHaveBeenCalledWith({
        userId: 'user1',
        kind: 'stock_alert',
        data: expect.objectContaining({
          medicineName: 'Lantus',
          remaining: 5,          // 5 doses, NÃO 1,25 ml rotulado "doses"
          daysRemaining: 5
        }),
        context: expect.objectContaining({ jobType: 'stock_alert_dispatcher' })
      });
    });
  });
  describe('sendDLQDigest', () => {
    it('envia o erro ao admin com o token de push mascarado (PO-SEC-138-4)', async () => {
      setMockData([
        { id: 'a', notification_type: 'dose_reminder', error_message: 'entrada ExponentPushToken[abc123]', last_error_message: null, created_at: '2026-12-06T10:00:00Z' },
        { id: 'b', notification_type: 'stock_alert', error_message: 'Expo 503', last_error_message: 'ExpoPushToken[zz] DeviceNotRegistered', created_at: '2026-12-06T10:00:00Z' },
      ]);

      await sendDLQDigest(mockDispatcher, { correlationId: 'c1' });

      const failures = mockDispatcher.dispatch.mock.calls[0][0].data.failures;
      expect(failures.map((f) => f.error_message)).toEqual([
        'entrada ExponentPushToken[***]',
        'ExpoPushToken[***] DeviceNotRegistered',
      ]);
      expect(JSON.stringify(failures)).not.toMatch(/PushToken\[(?!\*\*\*\])/);
    });
  });
  describe('buildDailyAdherenceData — varredura antes de medir (PO-138-6)', () => {
    const seedActiveAndCounts = () => {
      setMockData([{ id: 'p1', frequency: 'diário', interval_days: null, weekdays: null }]); // tratamento ativo
      setMockData([{ protocol_id: 'p1', medicine_id: 'm1', scheduled_for: '2026-12-06T23:00:00Z', tolerance_minutes: 60, status: 'missed', medicine: { name: 'Losartana' }, log: null }]);
    };

    it('fecha as pendentes de ontem ANTES de contar ontem', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
      seedActiveAndCounts();

      const data = await buildDailyAdherenceData('user1', 'Ana');

      expect(sweepMissedInstances).toHaveBeenCalledTimes(1);
      const sweepOrder = vi.mocked(sweepMissedInstances).mock.invocationCallOrder[0];
      const doseQueryOrders = mockSupabase.from.mock.calls
        .map((c, i) => (c[0] === 'dose_instances' ? mockSupabase.from.mock.invocationCallOrder[i] : null))
        .filter((o) => o !== null);
      expect(doseQueryOrders.length).toBeGreaterThan(0);
      expect(doseQueryOrders.every((o) => o > sweepOrder)).toBe(true);
      expect(data).toMatchObject({ title: 'Revisar: 1 dose de ontem' });
    });

    it('drain de várias linhas no mesmo minuto varre uma vez só', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
      seedActiveAndCounts();
      seedActiveAndCounts();

      await buildDailyAdherenceData('user1', 'Ana');
      await buildDailyAdherenceData('user2', 'Bia');

      expect(sweepMissedInstances).toHaveBeenCalledTimes(1);
    });

    it('falha da varredura não impede o relatório', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
      vi.mocked(sweepMissedInstances).mockRejectedValueOnce(new Error('sweep boom'));
      seedActiveAndCounts();

      const data = await buildDailyAdherenceData('user1', 'Ana');

      expect(data).toMatchObject({ body: 'Losartana, 20:00, sem registro. Toque para revisar.' });
    });

    it('varredura que falhou não se repete a cada linha do drain', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
      vi.mocked(sweepMissedInstances).mockRejectedValue(new Error('banco fora'));
      seedActiveAndCounts();
      seedActiveAndCounts();

      await buildDailyAdherenceData('user1', 'Ana');
      await buildDailyAdherenceData('user2', 'Bia');

      expect(sweepMissedInstances).toHaveBeenCalledTimes(1);
      vi.mocked(sweepMissedInstances).mockReset();
    });
  });
});
