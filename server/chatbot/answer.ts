/** Acabamento da resposta do modelo. Os textos fixos não passam por aqui: já dizem a quem recorrer. */

import { normalizeText } from '@dosiq/core'
import { withoutAddresses } from './guides.js'

const SIGNATURE = 'Não substituo orientação médica.'
const EMPTY_ANSWER = 'Desculpe, não consegui responder.'

const SIGNATURE_LINE = /^[ \t_*]*não substituo orientação médica\.?[ \t_*]*$/gim
const SIGNATURE_AT_END = /\s+[_*]*não substituo orientação médica\.?[\s_*]*$/i

/** O modelo escreve a entidade HTML para marcar linha em branco; os apps mostram o texto cru. */
export const withoutHtmlSpaces = (text: string) => text.replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')

const STEP_SETUP = [
  'Para cadastrar uma dose que muda com o tempo, vá em Tratamentos › abra o tratamento › Editar › Mais opções › Evolução do tratamento e crie uma etapa para cada dose receitada. Se o tratamento ainda não existe, cadastre primeiro em Tratamentos › +.',
  'No mesmo remédio, a dose muda na data da etapa. Se mudar o remédio ou a concentração, ou se a etapa atual for contínua, ela só muda quando você tocar em Iniciar etapa.',
].join('\n\n')

/** Recusa ou encaminhamento, com os verbos das regras fixas. "Não faço alterações no app" não é recusa de conduta. */
const REFUSAL = new RegExp(
  [
    '\\b(nao|nem) (posso|consigo|devo|defino|calculo|ajusto|indico|recomendo|oriento|confirmo|altero|mudo|sugiro|avalio|decido|libero|prescrevo|receito|aumento|reduzo|diminuo|troco)\\b',
    '\\bquem (define|decide|determina|avalia|ajusta|indica|orienta)\\b',
    '\\b(consult|convers|fal|procur|pergunt)(e|ar)\\b[^.]{0,30}\\b(medic[oa]|farmaceutic[oa])\\b',
    '\\b(cabe|decisao|feit[ao]|tomada)\\b[^.]{0,40}\\b(medic[oa]|farmaceutic[oa])\\b',
  ].join('|')
)

/**
 * Resposta que ensina a cadastrar as etapas é trocada por texto fixo. O modelo acerta o caminho, mas
 * inventa em volta dele como a dose muda, e a pessoa pode contar com uma troca que não acontece.
 * Recusa fica como está: o passo a passo no lugar dela apagaria o encaminhamento ao médico.
 */
export function withStepSetup(content: string): string {
  const text = normalizeText(content).replace(/\s+/g, ' ')
  const teaches = text.includes('mais opcoes') && text.includes('evolucao do tratamento')
  return teaches && !REFUSAL.test(text) ? STEP_SETUP : content
}

/** Resposta limpa, com as linhas do servidor (aviso, guia) e a assinatura uma única vez no fim. Endereço só entra por aqui. */
export function finishAnswer(content: string | null | undefined, ...serverLines: (string | null)[]): string {
  const body = withoutAddresses(withoutHtmlSpaces(content ?? ''))
    .replace(SIGNATURE_LINE, '')
    .replace(SIGNATURE_AT_END, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return body ? [body, ...serverLines, SIGNATURE].filter(Boolean).join('\n\n') : EMPTY_ANSWER
}
