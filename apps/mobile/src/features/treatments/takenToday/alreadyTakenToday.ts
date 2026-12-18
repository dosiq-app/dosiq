// Edição de um tratamento cuja dose de hoje já foi registrada: perguntar de novo criaria uma segunda dose no dia.
import { createDoseInstanceRepository, getEndOfDayISO, getStartOfDayISO, getTodayLocal } from '@dosiq/core'
import { supabase } from '@platform/supabase/nativeSupabaseClient'

/** Há ocorrência `taken` hoje (fuso do dono) para o tratamento? Falha de leitura ⇒ true (não pergunta). */
export async function alreadyTakenToday(protocol: { id?: string | null; user_id?: string | null } | null | undefined, tz: string): Promise<boolean> {
  if (!protocol?.id || !protocol.user_id) return true
  const today = getTodayLocal(tz)
  try {
    const repo = createDoseInstanceRepository({ client: supabase })
    const rows = (await repo.getWindow(protocol.user_id, getStartOfDayISO(today, tz), getEndOfDayISO(today, tz), { protocolIds: [protocol.id] })) as Array<{ status?: string }>
    return rows.some((r) => r.status === 'taken')
  } catch {
    return true
  }
}
