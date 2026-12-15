// Sugestão de horário de um tratamento, lida do último insight semanal de horário enviado.
//
// O servidor grava cada insight em `notification_log` (tipo `weekly_adherence`) com o destino do
// push: `{ protocolId, proposedTime, scheduleTime }`. O mesmo insight não se repete por 28 dias, então
// o cartão vale por essa janela — a pessoa reencontra a sugestão navegando, mesmo após dispensar o push.

import { instantToIso, getRawNow } from '@dosiq/core'
import { supabase } from '../../../platform/supabase/nativeSupabaseClient'

export const TIME_SUGGESTION_WINDOW_DAYS = 28
const MS_PER_DAY = 24 * 60 * 60 * 1000
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export type TimeSuggestionPair = { from: string; to: string }

type LogRow = { provider_metadata?: { navigation?: { params?: Record<string, unknown> } } | null }

/** Extrai o par agendado → proposto do destino gravado; formato inválido ⇒ null. */
export function pairFromLogRow(row: LogRow | null | undefined): TimeSuggestionPair | null {
  const params = row?.provider_metadata?.navigation?.params ?? {}
  const from = params.scheduleTime
  const to = params.proposedTime
  if (typeof from !== 'string' || typeof to !== 'string') return null
  if (!HHMM.test(from) || !HHMM.test(to) || from === to) return null
  return { from, to }
}

export async function fetchLatestTimeSuggestion(protocolId: string): Promise<TimeSuggestionPair | null> {
  const since = instantToIso(getRawNow().getTime() - TIME_SUGGESTION_WINDOW_DAYS * MS_PER_DAY)
  const { data, error } = await supabase
    .from('notification_log')
    .select('provider_metadata')
    .eq('protocol_id', protocolId)
    .eq('notification_type', 'weekly_adherence')
    .gte('sent_at', since)
    .order('sent_at', { ascending: false })
    .limit(5)
  if (error || !Array.isArray(data)) return null
  for (const row of data as LogRow[]) {
    const pair = pairFromLogRow(row)
    if (pair) return pair
  }
  return null
}
