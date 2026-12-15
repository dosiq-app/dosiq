import { renderHook, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTodayData } from '../useTodayData';
import { _buildHeaderData } from '../../screens/TodayScreen';
import * as dashboardService from '../../services/dashboardService';
import { getDeviceTimezoneNow, getScheduleTimezoneNow } from '@shared/timezone';
import { __resetScheduleTimezoneForTests } from '@shared/timezone/scheduleTimezone';

let mockDeviceTz: string | null = null;
jest.mock('@dosiq/core', () => ({
  ...jest.requireActual('@dosiq/core'),
  getDeviceTimezone: () => mockDeviceTz,
}));

jest.mock('../../../../platform/supabase/nativeSupabaseClient', () => ({
  supabase: { auth: { getSession: jest.fn(), getUser: jest.fn() } },
}));
import { supabase } from '../../../../platform/supabase/nativeSupabaseClient';

jest.mock('../../services/dashboardService');
jest.mock('@platform/analytics/productAnalytics', () => ({
  setMode: jest.fn(),
  setTreatmentCountBucket: jest.fn(),
}));
jest.mock('@treatments/services/protocolService', () => ({
  protocolService: { getAll: jest.fn().mockResolvedValue([]) },
}));
jest.mock('../_useTodayDerived', () => ({ useTodayDerived: jest.fn((data) => data) }));

const service = jest.mocked(dashboardService);
const mockedSupabase = supabase as unknown as { auth: { getSession: jest.Mock } };

// Só o relógio é fixo; timers reais para o waitFor.
function fixClock(iso: string) {
  jest.useFakeTimers({ now: new Date(iso), doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'nextTick', 'queueMicrotask', 'clearTimeout', 'clearInterval', 'clearImmediate'] });
}

function arrangeSettings(timezone: unknown) {
  mockedSupabase.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null });
  service.getUserSettings.mockResolvedValue({ timezone } as any);
  service.getActiveProtocols.mockResolvedValue([] as any);
  service.getScheduledProtocols.mockResolvedValue([] as any);
  service.getLogsForPeriod.mockResolvedValue([] as any);
  service.getDoseInstancesForPeriod.mockResolvedValue([] as any);
  service.getMedicinesData.mockResolvedValue({});
}

async function loadedDay() {
  const { result } = renderHook(() => useTodayData());
  await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 5000 });
  return result.current.data as { localDay: string; timezone: string };
}

describe('Hoje — dia da agenda × dia do aparelho', () => {
  beforeEach(() => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(null);
    jest.mocked(AsyncStorage.setItem).mockResolvedValue();
    __resetScheduleTimezoneForTests();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
    mockDeviceTz = null;
  });

  it('1ª carga com fuso da agenda = padrão: cada busca roda uma vez', async () => {
    fixClock('2026-12-10T15:00:00Z');
    arrangeSettings('America/Sao_Paulo');

    await loadedDay();

    expect(service.getActiveProtocols).toHaveBeenCalledTimes(1);
    expect(service.getScheduledProtocols).toHaveBeenCalledTimes(1);
    expect(service.getLogsForPeriod).toHaveBeenCalledTimes(1);
    expect(service.getDoseInstancesForPeriod).toHaveBeenCalledTimes(1);
  }, 10000);

  it('1ª carga, fuso diferente e dia diferente: refaz protocolos, agendados e janelas no fuso lido', async () => {
    fixClock('2026-12-10T12:30:00Z'); // 09:30 de 10/12 em SP; 02:30 de 11/12 em Kiritimati
    arrangeSettings('Pacific/Kiritimati');

    await loadedDay();

    expect(service.getActiveProtocols).toHaveBeenCalledTimes(2);
    expect(service.getScheduledProtocols).toHaveBeenCalledTimes(2);
    expect(service.getScheduledProtocols).toHaveBeenLastCalledWith('u1', '2026-12-11');
    expect(service.getLogsForPeriod).toHaveBeenLastCalledWith('u1', 14, 'Pacific/Kiritimati');
    expect(service.getDoseInstancesForPeriod).toHaveBeenLastCalledWith('u1', 14, 2, 'Pacific/Kiritimati');
  }, 10000);

  it('1ª carga, fuso diferente no mesmo dia: só as janelas de logs/doses são refeitas', async () => {
    fixClock('2026-12-10T15:00:00Z'); // 12:00 em SP, 11:00 em Manaus
    arrangeSettings('America/Manaus');

    await loadedDay();

    expect(service.getActiveProtocols).toHaveBeenCalledTimes(1);
    expect(service.getLogsForPeriod).toHaveBeenCalledTimes(2);
    expect(service.getLogsForPeriod).toHaveBeenLastCalledWith('u1', 14, 'America/Manaus');
    expect(service.getDoseInstancesForPeriod).toHaveBeenCalledTimes(2);
  }, 10000);

  it('UTC+14: aparelho e agenda em Kiritimati → header, anel e lista no dia 11/12', async () => {
    fixClock('2026-12-10T12:30:00Z'); // 02:30 de 11/12 em Kiritimati
    mockDeviceTz = 'Pacific/Kiritimati';
    arrangeSettings('Pacific/Kiritimati');

    const data = await loadedDay();

    expect(data.localDay).toBe('2026-12-11');
    expect(service.getActiveProtocols).toHaveBeenLastCalledWith('u1', '2026-12-11');
    expect(_buildHeaderData({ name: 'Ana' }, getDeviceTimezoneNow()).todayFormatted).toMatch(/^sexta-feira, 11 de dezembro/);
  }, 10000);

  it('SP × Lisboa: 01:00 em Lisboa → header no dia 11 (aparelho), anel e lista no dia 10 (agenda)', async () => {
    fixClock('2026-12-11T01:00:00Z'); // 01:00 de 11/12 em Lisboa = 22:00 de 10/12 em SP
    mockDeviceTz = 'Europe/Lisbon';
    arrangeSettings('America/Sao_Paulo');

    const data = await loadedDay();

    expect(getScheduleTimezoneNow()).toBe('America/Sao_Paulo');
    expect(data.localDay).toBe('2026-12-10');
    expect(service.getActiveProtocols).toHaveBeenLastCalledWith('u1', '2026-12-10');
    expect(_buildHeaderData({ name: 'Ana' }, getDeviceTimezoneNow()).todayFormatted).toMatch(/^sexta-feira, 11 de dezembro/);
  }, 10000);

  it.each([['Foo/Bar'], [''], [null]])('fuso da agenda inválido (%p) → Hoje no fuso padrão, sem RangeError', async (tz) => {
    fixClock('2026-12-11T01:00:00Z'); // 22:00 de 10/12 em SP
    arrangeSettings(tz);

    const data = await loadedDay();

    expect(data.timezone).toBe('America/Sao_Paulo');
    expect(data.localDay).toBe('2026-12-10');
    expect(getScheduleTimezoneNow()).toBe('America/Sao_Paulo');
  }, 10000);
});
