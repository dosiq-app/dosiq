// @dosiq/core/chatbot: contexto do assistente (CON-028) e o que web, app e servidor compartilham dele.

export { fetchChatbotContextData, CHATBOT_SETTINGS_SELECT, type ChatbotSettings } from './fetchChatbotContextData'
export { buildPatientContext, resolveMissedDose, MAX_CONTEXT_CHARS } from './buildPatientContext'
export { chatbotContextDataSchema, validateChatbotContextData } from './chatbotContextSchema'
// Textos de UI compartilhados web↔mobile (Onda 3, FR-013)
export { CHATBOT_DISCLAIMER, CHATBOT_QUICK_SUGGESTIONS, createWelcomeMessage } from './chatbotUiText'
export { classifyMessage, isUrgent, missedDoseText, GUARD_TEXTS, type GuardVerdict } from './messageGuard'
