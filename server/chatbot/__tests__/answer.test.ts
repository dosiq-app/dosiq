import { describe, it, expect } from 'vitest'
import { finishAnswer, withoutHtmlSpaces } from '../answer.js'

const SIGNED = 'Seu peso é **65 kg**.\n\nNão substituo orientação médica.'

describe('finishAnswer', () => {
  it.each([
    ['entidade antes da assinatura', 'Seu peso é **65 kg**.\n\n&nbsp;\nNão substituo orientação médica.'],
    ['entidade entre linhas em branco', 'Seu peso é **65 kg**.  \n\n&nbsp;\n\nNão substituo orientação médica.'],
    ['sem assinatura', 'Seu peso é **65 kg**.'],
    ['assinatura no mesmo parágrafo', 'Seu peso é **65 kg**. Não substituo orientação médica.'],
    ['assinatura em itálico', 'Seu peso é **65 kg**.\n\n_Não substituo orientação médica._'],
    ['assinatura repetida', 'Não substituo orientação médica.\n\nSeu peso é **65 kg**.\n\nNão substituo orientação médica.'],
    ['já certa', SIGNED],
  ])('%s', (_case, content) => {
    expect(finishAnswer(content)).toBe(SIGNED)
  })

  it('preserva lista, negrito no fim e parágrafos', () => {
    const body = '**Doses**\n- Lantus 15:00\n- Selozok 17:50\n\nTotal: **2**'
    expect(finishAnswer(body)).toBe(`${body}\n\nNão substituo orientação médica.`)
  })

  it('negrito antes da assinatura não perde o fechamento', () => {
    expect(finishAnswer('Total: **2** Não substituo orientação médica.')).toBe('Total: **2**\n\nNão substituo orientação médica.')
  })

  it.each([null, undefined, '', ' \n&nbsp;\n', 'Não substituo orientação médica.'])('sem conteúdo (%j) avisa que não respondeu', (content) => {
    expect(finishAnswer(content)).toBe('Desculpe, não consegui responder.')
  })
})

it('withoutHtmlSpaces troca as formas da entidade por espaço', () => {
  expect(withoutHtmlSpaces('a&nbsp;b&NBSP;c&#160;d')).toBe('a b c d')
})
