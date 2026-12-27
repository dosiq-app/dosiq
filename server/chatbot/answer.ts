/** Acabamento da resposta do modelo. Os textos fixos não passam por aqui: já dizem a quem recorrer. */

const SIGNATURE = 'Não substituo orientação médica.'
const EMPTY_ANSWER = 'Desculpe, não consegui responder.'

const SIGNATURE_LINE = /^[ \t_*]*não substituo orientação médica\.?[ \t_*]*$/gim
const SIGNATURE_AT_END = /\s+[_*]*não substituo orientação médica\.?[\s_*]*$/i

/** O modelo escreve a entidade HTML para marcar linha em branco; os apps mostram o texto cru. */
export const withoutHtmlSpaces = (text: string) => text.replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')

/** Resposta limpa, com a assinatura uma única vez e no fim, tenha o modelo escrito ou não. */
export function finishAnswer(content: string | null | undefined): string {
  const body = withoutHtmlSpaces(content ?? '')
    .replace(SIGNATURE_LINE, '')
    .replace(SIGNATURE_AT_END, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return body ? `${body}\n\n${SIGNATURE}` : EMPTY_ANSWER
}
