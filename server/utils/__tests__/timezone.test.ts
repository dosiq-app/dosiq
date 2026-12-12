import { describe, it, expect, vi, afterEach } from 'vitest';

const warn = vi.fn();
vi.mock('../../bot/logger.js', () => ({ createLogger: () => ({ warn, info: vi.fn(), error: vi.fn() }) }));

const { resolveUserTimezone, DEFAULT_TIMEZONE } = await import('../timezone.js');

afterEach(() => {
  vi.clearAllMocks();
  vi.clearAllTimers();
});

describe('resolveUserTimezone', () => {
  it.each(['America/Porto_Velho', 'Pacific/Kiritimati', 'Asia/Kathmandu'])('válido %s passa', (tz) => {
    expect(resolveUserTimezone(tz)).toBe(tz);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([null, undefined, '', '   ', 42])('ausente %s → SP sem evento', (raw) => {
    expect(resolveUserTimezone(raw)).toBe(DEFAULT_TIMEZONE);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(['Foo/Bar', 'x'.repeat(200), 'posix/Etc/GMT+99'])('inválido → SP + tz_invalid sem o valor', (raw) => {
    expect(resolveUserTimezone(raw, { userId: 'u1' })).toBe(DEFAULT_TIMEZONE);
    expect(warn).toHaveBeenCalledWith('tz_invalid', { userId: 'u1' });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(raw);
  });
});
