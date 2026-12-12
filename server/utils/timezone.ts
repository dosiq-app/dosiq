import { createLogger } from '../bot/logger.js';

export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

const logger = createLogger('timezone');
const validity = new Map<string, boolean>();

function isUsableTimezone(tz: string): boolean {
  const cached = validity.get(tz);
  if (cached !== undefined) return cached;
  let ok = false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz }).format(0);
    ok = true;
  } catch {
    ok = false;
  }
  validity.set(tz, ok);
  return ok;
}

/**
 * Fuso de agenda da usuária (`user_settings.timezone`) pronto para Intl.
 * Ausente ou inválido cai em São Paulo; o inválido gera o evento `tz_invalid` SEM o valor
 * recebido (texto livre da usuária não vai para log/Sentry).
 */
export function resolveUserTimezone(raw: unknown, context: { userId?: string } = {}): string {
  if (typeof raw !== 'string' || raw.trim() === '') return DEFAULT_TIMEZONE;
  if (raw.length <= 64 && isUsableTimezone(raw)) return raw;
  logger.warn('tz_invalid', { userId: context.userId ?? null });
  return DEFAULT_TIMEZONE;
}
