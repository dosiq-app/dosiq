/**
 * Dados da pessoa lidos no servidor com o login dela: a RLS do banco é a segunda barreira, além do
 * filtro por `user_id` de cada consulta (ADR-148). O que o cliente manda como contexto é ignorado.
 */
import { CHATBOT_SETTINGS_SELECT, fetchChatbotContextData, type ChatbotSettings } from '@dosiq/core'

const SETTINGS_TIMEOUT_MS = 4000

/** Cliente com o login de quem pergunta; nunca o da service role. */
type UserClient = Parameters<typeof fetchChatbotContextData>[0]['supabase']
type Settings = ChatbotSettings & { international_transfer_granted_at?: string | null }

/**
 * Configurações de quem autorizou o envio para fora do Brasil (ADR-112); nulo para quem não autorizou.
 * Vale no servidor porque app antigo ou chamada direta não passam pela tela de aviso. Erro de leitura
 * conta como não autorizado.
 */
export async function readConsentedSettings(client: UserClient, userId: string): Promise<ChatbotSettings | null> {
  try {
    const { data, error } = await client
      .from('user_settings')
      .select(`${CHATBOT_SETTINGS_SELECT}, international_transfer_granted_at`)
      .eq('user_id', userId)
      .abortSignal(AbortSignal.timeout(SETTINGS_TIMEOUT_MS))
      .maybeSingle()
    if (error) throw error
    const settings = data as unknown as Settings | null
    return settings?.international_transfer_granted_at ? settings : null
  } catch (error) {
    const { code, name } = (error ?? {}) as { code?: string; name?: string }
    console.error('[chatbot] leitura do consentimento falhou:', code || name || 'sem_codigo')
    return null
  }
}

/** Lê o contexto e registra só o tempo total e quais blocos faltaram. */
export async function readPatientData(client: UserClient, userId: string, settings: ChatbotSettings) {
  const startedAt = performance.now()
  const data = await fetchChatbotContextData({ supabase: client, getUserId: async () => userId, settings })
  console.log(JSON.stringify({
    service: 'chatbot-api',
    level: 'info',
    message: 'Context reads finished',
    durationMs: Math.round(performance.now() - startedAt),
    unavailable: data.unavailable,
  }))
  return data
}
