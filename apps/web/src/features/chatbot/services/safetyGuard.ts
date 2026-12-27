/**
 * Filtros de seguranca para mensagens do chatbot.
 * Bloqueia intencoes perigosas e adiciona disclaimer medico.
 */

import { classifyMessage, GUARD_TEXTS } from '@dosiq/core'
import {
  CHATBOT_DISCLAIMER,
  CHATBOT_HEALTH_KEYWORDS,
} from '@/features/chatbot/config/chatbotConfig'

export const DISCLAIMER = CHATBOT_DISCLAIMER

/**
 * Resposta que a web dá sem ir à rede, com a mesma função e o mesmo texto do servidor.
 * Dose esquecida e caneta seguem ao servidor: a resposta usa o cadastro da pessoa.
 */
export function validateUserMessage(message: string): { blocked: boolean; reason?: string } {
  const verdict = classifyMessage(message)
  if (verdict && verdict !== 'missedDose' && verdict !== 'pen') return { blocked: true, reason: GUARD_TEXTS[verdict] }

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
