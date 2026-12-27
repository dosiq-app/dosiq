/** Parâmetros da chamada ao modelo e limites da rota do assistente. */

/**
 * Máximo de tokens na resposta do LLM.
 * 1024 (era 512, era 300) — modelos com reasoning (ex.: gpt-oss-120b) gastam tokens
 * de raciocínio DENTRO deste teto, então 512 ainda truncava respostas com listas
 * (ex.: explicar todas as doses do paciente cortava no último item). 1024 dá folga
 * p/ raciocínio + resposta completa; custo Groq desprezível no free/dev tier.
 */
export const CHATBOT_MAX_TOKENS = 1024

/**
 * Temperature conservadora para respostas factuais (médico/farmácia).
 * Alta temperature → mais "criativo" → mais propenso a alucinar.
 * 0.2 favorece tokens de alta probabilidade (fatos > especulação).
 */
export const CHATBOT_TEMPERATURE = 0.2

/**
 * top_p = 1.0 desabilita nucleus sampling (considera todos os tokens).
 * Combinado com temperature baixa, maximiza factualidade.
 */
export const CHATBOT_TOP_P = 1.0

/** Raciocínio curto: respeita as mesmas regras e gasta menos do teto de resposta. */
const CHATBOT_REASONING_EFFORT = 'low'

/** Só a família gpt-oss aceita `low`; outro modelo em `GROQ_MODEL` recusaria a chamada com 400. */
export const reasoningParams = (model: string) =>
  model.startsWith('openai/gpt-oss-') ? { reasoning_effort: CHATBOT_REASONING_EFFORT } as const : {}

/** Trecho lido na triagem de urgência, que roda sem login e antes de validar o tamanho. */
export const CHATBOT_URGENCY_MAX_CHARS = 2000

/** Mensagens anteriores enviadas ao modelo. */
export const CHATBOT_MAX_HISTORY = 10

/** Tamanho de cada mensagem anterior: o histórico vem do cliente e não pode estourar a cota de tokens. */
export const CHATBOT_HISTORY_MAX_CHARS = 2000

/** Mensagens por pessoa em cada janela. */
export const CHATBOT_RATE_LIMIT_MAX = 30

/** Janela do limite de mensagens (1 hora). */
export const CHATBOT_RATE_LIMIT_WINDOW = 60 * 60 * 1000
