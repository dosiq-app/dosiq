// Comandos e alertas do bot no dia/hora local da usuária vinculada ao chat, lido de
// user_settings.timezone filtrado pelo user_id dela.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { STOCK_FORECAST_CASES } from '../../../packages/core/src/utils/__tests__/fixtures/stockForecastCases';

const mockDataQueue: any[] = [];

const { mockSupabase } = vi.hoisted(() => {
  const m: any = {
    from: vi.fn(function (this: any) { return this; }),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(() => Promise.resolve(mockDataQueue.shift() || { data: null, error: null })),
    then: vi.fn((onFulfilled: any) =>
      Promise.resolve(mockDataQueue.shift() || { data: [], error: null }).then(onFulfilled)),
  };
  return { mockSupabase: m };
});

vi.mock('../../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../../services/userService.js', () => ({ getUserIdByChatId: vi.fn(async () => 'user-kiri') }));

const { handleEstoque } = await import('../commands/estoque.js');
const { handleHistorico } = await import('../commands/historico.js');
const { _biologicalExpiryDaysLeft } = await import('../reminders/stockAlerts.js');

const base = STOCK_FORECAST_CASES[0];

beforeEach(() => {
  vi.useFakeTimers();
  // 11:00 UTC de 12/12: ainda 12/12 em São Paulo (08:00), já 13/12 em Kiritimati (01:00, UTC+14).
  vi.setSystemTime(new Date(Date.UTC(2026, 11, 12, 11, 0, 0)));
});
afterEach(() => {
  vi.useRealTimers();
  mockDataQueue.length = 0;
  vi.clearAllMocks();
  vi.clearAllTimers();
});

async function runEstoque(timezone: string | null) {
  const bot = { sendMessage: vi.fn(async (_id: number, _text: string, _opts?: unknown) => ({})) };
  const protocols = base.protocols.map((p: any) => ({ ...p, active: true, start_date: '2026-12-13', end_date: null }));
  mockDataQueue.push({ data: { stock_tracking_enabled: true }, error: null });
  mockDataQueue.push({ data: [{ ...base.medicine, stock: [{ quantity: 30 }], protocols }], error: null });
  mockDataQueue.push({ data: timezone === null ? null : { timezone }, error: null });
  await handleEstoque(bot, { chat: { id: 1 } });
  return String(bot.sendMessage.mock.calls[0]?.[1] ?? '');
}

describe('/estoque no fuso da usuária', () => {
  it('UTC+14: tratamento que começa "amanhã" em SP já é vigente hoje para a usuária', async () => {
    const text = await runEstoque('Pacific/Kiritimati');
    expect(text).toContain('Estoque de Medicamentos');
    expect(text).not.toContain('Não há medicamentos com protocolos ativos');
  });

  it('mesmo instante em São Paulo: ainda não vigente', async () => {
    const text = await runEstoque('America/Sao_Paulo');
    expect(text).toContain('Não há medicamentos com protocolos ativos');
  });

  it('fuso inválido cai para São Paulo sem derrubar o comando', async () => {
    const text = await runEstoque('Foo/Bar');
    expect(text).toContain('Não há medicamentos com protocolos ativos');
  });

  it('lê o fuso só da usuária vinculada ao chat (filtro por user_id)', async () => {
    await runEstoque('Pacific/Kiritimati');
    const fromCalls = mockSupabase.from.mock.calls.map((c: any[]) => c[0]);
    const selectCalls = mockSupabase.select.mock.calls.map((c: any[]) => c[0]);
    const tzIdx = selectCalls.indexOf('timezone');
    expect(tzIdx).toBeGreaterThanOrEqual(0);
    expect(fromCalls[tzIdx]).toBe('user_settings');
    expect(mockSupabase.eq.mock.calls[tzIdx]).toEqual(['user_id', 'user-kiri']);
  });
});

describe('/historico no fuso da usuária', () => {
  async function runHistorico(timezone: string) {
    const bot = { sendMessage: vi.fn(async (_id: number, _text: string, _opts?: unknown) => ({})) };
    mockDataQueue.push({ data: [{ taken_at: '2026-12-12T11:00:00Z', quantity_taken: 1, medicine: { name: 'Remédio' } }], error: null });
    mockDataQueue.push({ data: { timezone }, error: null });
    await handleHistorico(bot, { chat: { id: 1 } });
    return String(bot.sendMessage.mock.calls[0]?.[1] ?? '');
  }

  it('UTC+14: dose das 11:00 UTC aparece em 13/12 às 01:00', async () => {
    expect(await runHistorico('Pacific/Kiritimati')).toContain('13/12 às 01:00');
  });

  it('São Paulo: a mesma dose aparece em 12/12 às 08:00', async () => {
    expect(await runHistorico('America/Sao_Paulo')).toContain('12/12 às 08:00');
  });
});

describe('dias até vencer após aberto, no dia local da usuária', () => {
  // Vence às 08:00 UTC de 15/12: 05:00 de 15/12 em SP, 22:00 de 15/12 em Kiritimati.
  const lot = { opened_at: '2026-12-05T08:00:00Z', medicine: { shelf_life_days: 10 } };

  it('São Paulo (hoje 12/12) = 3 dias; Kiritimati (hoje 13/12) = 2 dias', () => {
    expect(_biologicalExpiryDaysLeft(lot, 'America/Sao_Paulo')).toBe(3);
    expect(_biologicalExpiryDaysLeft(lot, 'Pacific/Kiritimati')).toBe(2);
  });
});
