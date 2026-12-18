import { reviewQueue, presentationLabel, formChangeBody, conversionLabel } from '@medications/utils/formChangeReview'

const comprimido = { id: 'm1', name: 'Losartana', presentation: 'comprimido', dosage_per_pill: 25, dosage_unit: 'mg' }
const injetavel = { ...comprimido, presentation: 'injetavel', dosage_per_pill: 5, dosage_unit: 'mg/ml', concentration_volume_ml: 0.5 }
const t1 = { id: 'p1', name: 'Pressão', active: true, dosage_per_intake: 1, intake_unit: null }
const t2 = { id: 'p2', name: 'Pressão noite', active: true, dosage_per_intake: 2, intake_unit: null }

describe('reviewQueue (AC7.5/AC7.10)', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('forma mudou ⇒ cada tratamento ativo entra, na ordem', () => {
    const q = reviewQueue({ before: comprimido, after: injetavel, protocols: [t1, t2] })
    expect(q.map((r) => r.protocol.id)).toEqual(['p1', 'p2'])
    expect(q[0]).toMatchObject({ formChanged: true, fromLabel: 'comprimido', toLabel: 'injetável' })
  })

  it('sem tratamento (vazio ou null) ⇒ fila vazia', () => {
    expect(reviewQueue({ before: comprimido, after: injetavel, protocols: [] })).toEqual([])
    expect(reviewQueue({ before: comprimido, after: injetavel, protocols: null })).toEqual([])
  })

  it('tratamento inativo fica fora', () => {
    const q = reviewQueue({ before: comprimido, after: injetavel, protocols: [{ ...t1, active: false }, t2] })
    expect(q.map((r) => r.protocol.id)).toEqual(['p2'])
  })

  it('só o nome mudou ⇒ fila vazia (não incomoda)', () => {
    expect(reviewQueue({ before: comprimido, after: { ...comprimido, name: 'Losartana 25' }, protocols: [t1] })).toEqual([])
  })

  it('forma igual, aviso de dose NOVO ⇒ entra com os avisos', () => {
    const pen = { ...injetavel, dosage_per_pill: 5 } // 2,5 mg/0,5 mL salvo como razão 5 mg/mL
    const smaller = { ...pen, dosage_per_pill: 2 } // agora 1 mg/0,5 mL
    const dose = { ...t1, dosage_per_intake: 2.5, intake_unit: 'mg' }
    const q = reviewQueue({ before: pen, after: smaller, protocols: [dose] })
    expect(q).toHaveLength(1)
    expect(q[0].formChanged).toBe(false)
    expect(q[0].warnings.map((w) => w.kind)).toContain('exceeds_pen')
  })

  it('aviso que já existia antes não reabre a folha', () => {
    const pen = { ...injetavel, dosage_per_pill: 2 }
    const dose = { ...t1, dosage_per_intake: 2.5, intake_unit: 'mg' }
    expect(reviewQueue({ before: pen, after: { ...pen, name: 'Outro nome' }, protocols: [dose] })).toEqual([])
  })

  it('forma antes nula (legado) conta como troca, com rótulo neutro', () => {
    const q = reviewQueue({ before: { ...comprimido, presentation: null }, after: injetavel, protocols: [t1] })
    expect(q[0]).toMatchObject({ formChanged: true, fromLabel: 'sem forma informada' })
  })

  it('dose vazia no tratamento: sem aviso, entra só pela troca de forma', () => {
    const q = reviewQueue({ before: comprimido, after: injetavel, protocols: [{ ...t1, dosage_per_intake: null }] })
    expect(q[0].warnings).toEqual([])
  })
})

describe('presentationLabel', () => {
  it('minúsculo e com acento', () => {
    expect(presentationLabel('injetavel')).toBe('injetável')
    expect(presentationLabel(undefined)).toBe('sem forma informada')
  })
})

describe('reviewQueue — classe da força e conversão B3 (spec 135, PO-135-2/3)', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })
  const mg = { ...comprimido, presentation: 'injetavel', dosage_per_pill: 2.5, dosage_unit: 'mg' }
  const mgml = { ...mg, dosage_per_pill: 5, dosage_unit: 'mg/ml' }
  const ui = { ...mg, dosage_unit: 'ui' }

  it('mg → mg/mL na mesma forma abre a folha', () => {
    const q = reviewQueue({ before: mg, after: mgml, protocols: [t1] })
    expect(q).toHaveLength(1)
    expect(formChangeBody(q[0])).toBe('A dosagem do remédio mudou. Revise a dose do tratamento antes do próximo lembrete.')
  })
  it('UI → mg/mL abre; mg → mg não abre', () => {
    expect(reviewQueue({ before: ui, after: mgml, protocols: [t1] })).toHaveLength(1)
    expect(reviewQueue({ before: mg, after: { ...mg, dosage_per_pill: 5 }, protocols: [t1] })).toEqual([])
  })
  it('comprimido 2,5 mg → caneta dose única 2,5 mg com catálogo ⇒ "Usar 2,5 mg"', () => {
    const before = { ...comprimido, dosage_per_pill: 2.5 }
    const entries = [{ d: 5, u: 'mg/ml', lv: 0.5, amb: false, dd: [] }] as any
    const [item] = reviewQueue({ before, after: injetavel, protocols: [t1], entries })
    expect(item.conversion).toEqual({ dose: 2.5, intakeUnit: 'mg' })
    expect(conversionLabel(item)).toBe('Usar 2,5 mg')
  })
  it('sem catálogo ou com escada ⇒ sem botão', () => {
    const before = { ...comprimido, dosage_per_pill: 2.5 }
    expect(reviewQueue({ before, after: injetavel, protocols: [t1] })[0].conversion).toBeNull()
    const entries = [{ d: 5, u: 'mg/ml', lv: 0.5, amb: false, dd: [] }] as any
    const withSteps = { ...t1, titration_steps: [{ status: 'ativa' }] }
    expect(reviewQueue({ before, after: injetavel, protocols: [withSteps], entries })[0].conversion).toBeNull()
  })
})

describe('reviewQueue — unidade de contagem da dose', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('trocas silenciosas na mesma família de contagem devolvem []', () => {
    const capsula = { ...comprimido, presentation: 'capsula' }
    expect(reviewQueue({ before: comprimido, after: capsula, protocols: [t1] })).toEqual([])
    expect(reviewQueue({ before: capsula, after: comprimido, protocols: [t1] })).toEqual([])

    const pomada = { ...comprimido, presentation: 'pomada', dosage_unit: 'un' }
    const spray = { ...comprimido, presentation: 'spray', dosage_unit: 'un' }
    const outro = { ...comprimido, presentation: 'outro', dosage_unit: 'un' }
    const nulo = { ...comprimido, presentation: null, dosage_unit: 'un' }
    expect(reviewQueue({ before: pomada, after: spray, protocols: [t1] })).toEqual([])
    expect(reviewQueue({ before: spray, after: pomada, protocols: [t1] })).toEqual([])
    expect(reviewQueue({ before: spray, after: outro, protocols: [t1] })).toEqual([])
    expect(reviewQueue({ before: outro, after: spray, protocols: [t1] })).toEqual([])
    expect(reviewQueue({ before: outro, after: nulo, protocols: [t1] })).toEqual([])
    expect(reviewQueue({ before: nulo, after: outro, protocols: [t1] })).toEqual([])

    const liqMg = { ...comprimido, presentation: 'liquido', dosage_per_pill: 10, dosage_unit: 'mg/ml' }
    const liqUi = { ...comprimido, presentation: 'liquido', dosage_per_pill: 10, dosage_unit: 'ui/ml' }
    expect(reviewQueue({ before: liqMg, after: liqUi, protocols: [t1] })).toEqual([])
    expect(reviewQueue({ before: liqUi, after: liqMg, protocols: [t1] })).toEqual([])
  })

  it('troca silenciosa com aviso novo de plausibilidade entra sem marcar troca de forma', () => {
    const before = { ...comprimido, dosage_per_pill: 5, dosage_unit: 'mg', concentration_volume_ml: 0.5 }
    const after = { ...comprimido, presentation: 'capsula', dosage_per_pill: 2, dosage_unit: 'mg', concentration_volume_ml: 0.5 }
    const protocol = { ...t1, dosage_per_intake: 2.5, intake_unit: 'mg' }

    const q = reviewQueue({ before, after, protocols: [protocol] })
    expect(q).toHaveLength(1)
    expect(q[0].formChanged).toBe(false)
    expect(q[0].warnings.map((w) => w.kind)).toContain('exceeds_pen')
    expect(formChangeBody(q[0])).toBe('A dosagem do remédio mudou. Revise a dose do tratamento antes do próximo lembrete.')
  })

  it('mudanças de família ou unidade de contagem marcam formChanged: true', () => {
    const liquido = { ...comprimido, presentation: 'liquido', dosage_per_pill: 10, dosage_unit: 'mg/ml' }
    const injInteiro = { ...comprimido, presentation: 'injetavel', dosage_per_pill: 2.5, dosage_unit: 'mg' }
    const injMgMl = { ...comprimido, presentation: 'injetavel', dosage_per_pill: 5, dosage_unit: 'mg/ml' }
    const injUiMl = { ...comprimido, presentation: 'injetavel', dosage_per_pill: 100, dosage_unit: 'ui/ml' }
    const injSemUnidade = { ...comprimido, presentation: 'injetavel', dosage_per_pill: 5, dosage_unit: null }
    const pomada = { ...comprimido, presentation: 'pomada', dosage_unit: 'un' }
    const spray = { ...comprimido, presentation: 'spray', dosage_unit: 'un' }
    const outro = { ...comprimido, presentation: 'outro', dosage_unit: 'un' }
    const nulo = { ...comprimido, presentation: null, dosage_unit: 'un' }

    expect(reviewQueue({ before: comprimido, after: liquido, protocols: [t1] })[0]?.formChanged).toBe(true)
    expect(reviewQueue({ before: liquido, after: injMgMl, protocols: [t1] })[0]?.formChanged).toBe(true)
    expect(reviewQueue({ before: injMgMl, after: liquido, protocols: [t1] })[0]?.formChanged).toBe(true)
    expect(reviewQueue({ before: spray, after: comprimido, protocols: [t1] })[0]?.formChanged).toBe(true)

    for (const other of [pomada, spray, outro, nulo]) {
      expect(reviewQueue({ before: injInteiro, after: other, protocols: [t1] })[0]?.formChanged).toBe(true)
      expect(reviewQueue({ before: other, after: injInteiro, protocols: [t1] })[0]?.formChanged).toBe(true)
    }

    expect(reviewQueue({ before: injInteiro, after: injMgMl, protocols: [t1] })[0]?.formChanged).toBe(true)
    expect(reviewQueue({ before: injMgMl, after: injInteiro, protocols: [t1] })[0]?.formChanged).toBe(true)

    const qMgUi = reviewQueue({ before: injMgMl, after: injUiMl, protocols: [t1] })
    expect(qMgUi).toHaveLength(1)
    expect(qMgUi[0].formChanged).toBe(true)
    expect(formChangeBody(qMgUi[0])).toBe('A dosagem do remédio mudou. Revise a dose do tratamento antes do próximo lembrete.')

    const qUiMg = reviewQueue({ before: injUiMl, after: injMgMl, protocols: [t1] })
    expect(qUiMg).toHaveLength(1)
    expect(qUiMg[0].formChanged).toBe(true)

    expect(reviewQueue({ before: injSemUnidade, after: injMgMl, protocols: [t1] })[0]?.formChanged).toBe(true)
    expect(reviewQueue({ before: injMgMl, after: injSemUnidade, protocols: [t1] })[0]?.formChanged).toBe(true)
    expect(reviewQueue({ before: comprimido, after: injSemUnidade, protocols: [t1] })[0]?.formChanged).toBe(true)
  })

  it('capsula → injetavel com catálogo continua propondo conversão equivalente', () => {
    const before = { ...comprimido, presentation: 'capsula', dosage_per_pill: 2.5 }
    const entries = [{ d: 5, u: 'mg/ml', lv: 0.5, amb: false, dd: [] }] as any
    const q = reviewQueue({ before, after: injetavel, protocols: [t1], entries })
    expect(q).toHaveLength(1)
    expect(q[0].formChanged).toBe(true)
    expect(q[0].conversion).toEqual({ dose: 2.5, intakeUnit: 'mg' })
  })

  it('editar apenas o nome de injetável com unidade null, g ou un devolve []', () => {
    for (const dosage_unit of [null, 'g', 'un'] as const) {
      const base = { ...comprimido, presentation: 'injetavel', dosage_per_pill: 5, dosage_unit }
      expect(reviewQueue({ before: base, after: { ...base, name: 'Outro nome' }, protocols: [t1] })).toEqual([])
    }
  })
})
