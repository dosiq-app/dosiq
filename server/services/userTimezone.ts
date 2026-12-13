import { supabase } from './supabase.js';
import { resolveUserTimezone } from '../utils/timezone.js';
import { createLogger } from '../bot/logger.js';

const logger = createLogger('UserTimezone');

/**
 * Fuso de agenda da usuária para comandos do bot (1 select por comando).
 * Sem linha em `user_settings` ou com valor inválido ⇒ São Paulo (ver resolveUserTimezone).
 */
export async function fetchUserTimezone(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from('user_settings')
    .select('timezone')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) logger.warn('fetch_user_timezone_failed', { userId, code: error.code });
  return resolveUserTimezone(data?.timezone, { userId });
}
