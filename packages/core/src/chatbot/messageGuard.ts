/**
 * Filtro da pergunta antes do modelo. A web e o servidor usam esta mesma função: a web responde
 * sem ir à rede, e o servidor barra quem chama a rota direto.
 */

const BLOCKED_PATTERNS = [
  /qual\s+(dosagem|dose)\s+(devo|posso|preciso)/i,
  /posso\s+(parar|interromper|suspender)\s+de\s+tomar/i,
  /substituir\s+.+\s+por/i,
  /diagnostico|diagnosticar/i,
  /receitar|prescrever/i,
  /efeito\s+colateral\s+grave/i,
]

export const REFUSAL_TEXT =
  'Não posso recomendar dosagens, diagnósticos ou mudanças no tratamento. Consulte seu médico.'

/** Pedido que o assistente não responde: dose, diagnóstico ou mudança de tratamento. */
export function isBlockedMessage(message: string): boolean {
  return BLOCKED_PATTERNS.some((pattern) => pattern.test(message))
}
