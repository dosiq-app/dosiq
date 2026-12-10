// Texto e destino dos itens da Avisos.
//
// O corpo gravado em `notification_log` é o texto do Telegram. Como o Telegram não tem campo de
// título, alguns tipos abrem o corpo com o título em negrito. Na Avisos o título tem lugar próprio
// (coluna `title`), então essa primeira linha sai do corpo.

/** Tipos cujo título vem da coluna `title` (copy montada pelo servidor). */
const STORED_TITLE_KINDS: ReadonlyArray<string> = [
  'adherence_report',
  'weekly_adherence',
  'monthly_report',
  'titration_alert',
]

/** O corpo começa com uma linha inteira em negrito seguida de linha em branco. */
const LEADING_BOLD_LINE = /^\*[^*\n]+\*\n\n/

export function usesStoredTitle(type: string | null | undefined): boolean {
  return !!type && STORED_TITLE_KINDS.includes(type)
}

/** Remove a linha de título em negrito do início do corpo; demais tipos ficam intactos. */
export function stripTelegramTitleLine(type: string | null | undefined, body: string | null | undefined): string | null {
  if (body == null) return null
  if (!usesStoredTitle(type)) return body
  return body.replace(LEADING_BOLD_LINE, '')
}

type InboxItemLike = {
  protocol_id?: string | null
  provider_metadata?: {
    protocolId?: unknown
    navigation?: { params?: { protocolId?: unknown; proposedTime?: unknown; scheduleTime?: unknown } }
  } | null
}

/**
 * Tratamento de destino do toque "Ver tratamento": a coluna, o metadado do envio ou o destino do
 * push. Sem nenhum ⇒ null, e a Avisos abre a lista de Tratamentos.
 */
export function resolveInboxTreatment(item: InboxItemLike): { protocolId: string; proposedTime?: unknown; scheduleTime?: unknown } | null {
  const meta = item.provider_metadata ?? {}
  const navParams = meta.navigation?.params ?? {}
  const candidates = [item.protocol_id, meta.protocolId, navParams.protocolId]
  const protocolId = candidates.find((c): c is string => typeof c === 'string' && c.length > 0)
  if (!protocolId) return null
  return { protocolId, proposedTime: navParams.proposedTime, scheduleTime: navParams.scheduleTime }
}
