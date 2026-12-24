/**
 * Configurações do chat na web: limites locais, textos de tela e histórico.
 *
 * Regras do assistente e parâmetros do modelo ficam só no servidor (`server/chatbot/`).
 */

// -- Conversa --

/** Máximo de turnos de conversa mantidos no histórico. */
export const CHATBOT_MAX_HISTORY = 10

// -- Rate Limiting --

/** Máximo de mensagens por janela de tempo. */
export const CHATBOT_RATE_LIMIT_MAX = 30

/** Janela de rate limit em ms (1 hora). */
export const CHATBOT_RATE_LIMIT_WINDOW = 60 * 60 * 1000

// Textos de tela vêm do core, a mesma fonte do app. O aviso médico fica no banner, não nas boas-vindas.
export {
  CHATBOT_DISCLAIMER,
  CHATBOT_QUICK_SUGGESTIONS,
  createWelcomeMessage,
} from '@dosiq/core'

/** Palavras-chave que disparam o disclaimer na resposta. */
export const CHATBOT_HEALTH_KEYWORDS = [
  'medicamento',
  'remedio',
  'dose',
  'tratamento',
  'saude',
  'sintoma',
]

// -- Persistência de Histórico --

/** Chave do localStorage para persistir histórico de conversa. */
export const CHATBOT_HISTORY_STORAGE_KEY = 'mr_chat_history'

/** Máximo de mensagens a manter e exibir no histórico persistido (10 turnos = 20 mensagens). */
export const CHATBOT_HISTORY_MAX_DISPLAY = 20
