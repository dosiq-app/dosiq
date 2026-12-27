import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { GUARD_TEXTS } from '@dosiq/core'
import { GUIDE_TOPICS, guideLineFor, PEN_DEADLINES, penText, weeklyMissedDoseLine, withoutAddresses } from '../guides.js'

const GUIDES = path.join(import.meta.dirname, '../../../apps/web/public/guia')

describe('fonte única com o guia', () => {
  it('todo endereço tem página', () => {
    for (const slug of [...GUIDE_TOPICS.map((topic) => topic.slug), 'esqueci-dose-semanal', 'validade-caneta-aberta']) {
      expect(existsSync(path.join(GUIDES, `${slug}.html`)), slug).toBe(true)
    }
  })

  // No .md o prazo está na linha do produto; no .html, na linha da tabela.
  const markdown = readFileSync(path.join(GUIDES, 'validade-caneta-aberta.md'), 'utf8').replace(/®/g, '').split('\n')
  const rows: string[] = readFileSync(path.join(GUIDES, 'validade-caneta-aberta.html'), 'utf8').match(/<tr[\s\S]*?<\/tr>/g) ?? []
  it.each(PEN_DEADLINES.flatMap(({ products, deadline, text }) => products.map((product) => [product, deadline, text(product)])))(
    '%s: %s', (product, deadline, text) => {
      const line = markdown.find((row) => row.startsWith('- **') && row.includes(product))
      expect(line).toContain(deadline)
      expect(text).toContain(deadline)
      expect(text).toContain(product)
      expect(text.includes('30 °C')).toBe(line!.includes('30 °C'))
      const row = rows.find((html) => html.includes(product))
      expect(row?.toLowerCase()).toContain(deadline)
    }
  )
})

describe('guideLineFor', () => {
  it.each([
    ['Onde devo aplicar desta vez?', 'rodizio-aplicacao'],
    ['Como faço o rodízio?', 'rodizio-aplicacao'],
    ['Em qual lado eu aplico agora?', 'rodizio-aplicacao'],
    ['Como faço o alarme tocar mesmo no silencioso?', 'alarme-remedio-silencioso-iphone-android'],
    ['Que horas tomo de 8 em 8 horas?', 'horario-8-em-8-horas'],
    ['remédio de doze em doze horas', 'horario-12-em-12-horas'],
    ['a cada 6h, quais horários?', 'horario-6-em-6-horas'],
    ['Qual o melhor horário para tomar losartana?', 'melhor-horario-remedio-pressao'],
    ['Sinvastatina: de manhã ou à noite?', 'melhor-horario-remedio-colesterol'],
    ['melhor hora para a metformina', 'melhor-horario-remedio-diabetes'],
    ['melhor horário do Puran', 'melhor-horario-remedio-tireoide'],
  ])('%s', (question, slug) => {
    expect(guideLineFor(question)).toBe(`Guia do dosiq: https://dosiq.app/guia/${slug}`)
  })

  it.each([
    'como está minha adesão?', 'Onde eu anoto minha pressão?', 'Quando e onde apliquei da última vez?', 'Onde eu mudo o horário do lembrete?',
    'Como faço para não receber aviso de madrugada?', 'Qual a dose das 12?', 'Quando é minha próxima aplicação?', '',
  ])('sem guia: %s', (question) => {
    expect(guideLineFor(question)).toBeNull()
  })
})

describe('withoutAddresses', () => {
  it.each([
    ['Certo.\nVeja: https://dosiq.app/guia/x', 'Certo.'],
    ['Leia o [guia do rodízio](https://dositq.app/x) antes.', 'Leia o guia do rodízio antes.'],
    ['Certo.\n- dosiq.app/guia/x', 'Certo.'],
    ['Acesse www.exemplo.com.br, por favor.', 'Acesse, por favor.'],
    ['Escreva para ajuda@dositq.app se precisar.', 'Escreva para se precisar.'],
    ['Certo.\nE-mail: ajuda@dosiq.app', 'Certo.'],
    ['Confira em consultas.anvisa.gov.br/#/bulario.', 'Confira em.'],
    ['Losartana 50 mg às 08:00. Depois, 1.000 mg.', 'Losartana 50 mg às 08:00. Depois, 1.000 mg.'],
    ['Tome nota.Comprimido registrado.', 'Tome nota.Comprimido registrado.'],
    ['**Doses**\n- Lantus 15:00\n\nTotal: **2**', '**Doses**\n- Lantus 15:00\n\nTotal: **2**'],
  ])('%j', (text, expected) => {
    expect(withoutAddresses(text)).toBe(expected)
  })
})

describe('penText', () => {
  const pen = (name: string) => ({ id: name, name, presentation: 'injetavel' })
  const LINK = 'https://dosiq.app/guia/validade-caneta-aberta'
  const hasDeadline = (text: string) => /Pela bula/.test(text)

  it('usa o produto citado, mesmo que o cadastro tenha outro', () => {
    const text = penText('A caneta do Ozempic aberta dura quanto?', [pen('Mounjaro')])
    expect(text).toContain('Ozempic dura 42 dias')
    expect(text).not.toContain('Mounjaro')
  })

  it('escada do mesmo produto conta como uma caneta só', () => {
    expect(penText('Posso guardar a caneta fora da geladeira?', [pen('Mounjaro'), pen('Mounjaro 5 mg')])).toContain('até 21 dias')
  })

  it.each([
    ['nenhuma caneta', 'A caneta aberta vai na geladeira?', []],
    ['duas canetas', 'A caneta aberta vai na geladeira?', [pen('Mounjaro'), pen('Ozempic')]],
    ['caneta sem prazo no cadastro', 'A caneta aberta vai na geladeira?', [pen('Lantus')]],
    ['insulina ao lado do Mounjaro', 'A caneta aberta vai na geladeira?', [pen('Mounjaro'), pen('Lantus')]],
    ['outro produto na pergunta', 'Tresiba aberta dura quanto?', [pen('Mounjaro')]],
    ['princípio ativo na pergunta', 'semaglutida aberta dura quanto?', [pen('Mounjaro')]],
    ['dois produtos na pergunta', 'Ozempic e Mounjaro duram igual?', []],
  ])('sem prazo, com o link: %s', (_case, question, medicines) => {
    const text = penText(question, medicines)
    expect(hasDeadline(text)).toBe(false)
    expect(text).toContain(LINK)
    expect(text).toContain('bula')
  })

  it('nenhuma resposta de socorro ou recusa leva guia', () => {
    for (const kind of ['suicide', 'overdose', 'symptom', 'refusal'] as const) expect(GUARD_TEXTS[kind]).not.toContain('dosiq.app')
  })
})

describe('weeklyMissedDoseLine', () => {
  const medicines = [{ id: 'm', name: 'Mounjaro' }, { id: 'l', name: 'Losartana' }]
  const weekly = { id: '1', medicine_id: 'm', frequency: 'semanal', weekdays: ['sábado'], active: true }
  const daily = { id: '2', medicine_id: 'l', frequency: 'diário', active: true }

  it('só tratamento semanal, ou o semanal citado', () => {
    expect(weeklyMissedDoseLine('esqueci a dose', { medicines, protocols: [weekly] })).toContain('/esqueci-dose-semanal')
    expect(weeklyMissedDoseLine('esqueci o Mounjaro', { medicines, protocols: [weekly, daily] })).toContain('/esqueci-dose-semanal')
  })

  it('nome com espaço ou pontuação não vira citação de tudo', () => {
    const odd = [{ id: 'm', name: ' Mounjaro' }, { id: 'l', name: '---- (de)' }]
    expect(weeklyMissedDoseLine('esqueci o Mounjaro', { medicines: odd, protocols: [weekly, daily] })).toContain('/esqueci-dose-semanal')
    expect(weeklyMissedDoseLine('esqueci a dose', { medicines: odd, protocols: [weekly, daily] })).toBeNull()
  })

  it.each([
    ['sem saber qual', 'esqueci a dose', [weekly, daily]],
    ['diário citado', 'esqueci a losartana', [weekly, daily]],
    ['três vezes por semana', 'esqueci a dose', [{ ...weekly, weekdays: ['segunda', 'quarta', 'sexta'] }]],
    ['pausado', 'esqueci a dose', [{ ...weekly, active: false }]],
    ['diário pausado citado', 'esqueci a losartana', [weekly, { ...daily, active: false }]],
    ['nenhum tratamento', 'esqueci a dose', []],
  ])('sem guia: %s', (_case, question, protocols) => {
    expect(weeklyMissedDoseLine(question, { medicines, protocols })).toBeNull()
  })
})
