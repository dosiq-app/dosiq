/**
 * Filtros de seguranca para mensagens do chatbot.
 * Bloqueia intencoes perigosas e adiciona disclaimer medico.
 */

import { isBlockedMessage, REFUSAL_TEXT } from '@dosiq/core'
import {
  CHATBOT_DISCLAIMER,
  CHATBOT_HEALTH_KEYWORDS,
} from '@/features/chatbot/config/chatbotConfig'

export const DISCLAIMER = CHATBOT_DISCLAIMER

/**
 * Valida mensagem do usuario antes de enviar ao LLM.
 * @param {string} message
 * @returns {{ blocked: boolean, reason?: string }}
 */
export function validateUserMessage(message) {
  if (isBlockedMessage(message)) return { blocked: true, reason: REFUSAL_TEXT }

  if (message.length > 500) {
    return {
      blocked: true,
      reason: 'Mensagem muito longa. Tente ser mais conciso (máx 500 caracteres).',
    }
  }

  return { blocked: false }
}

/**
 * Adiciona disclaimer a resposta do LLM se necessario.
 * @param {string} response
 * @returns {string}
 */
export function addDisclaimerIfNeeded(response) {
  const hasHealthContent = CHATBOT_HEALTH_KEYWORDS.some((kw) => response.toLowerCase().includes(kw))

  if (hasHealthContent && !response.includes('Não substituo')) {
    return `${response}\n\n_${CHATBOT_DISCLAIMER}_`
  }

  return response
}
