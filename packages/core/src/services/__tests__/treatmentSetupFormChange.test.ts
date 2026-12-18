import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { convertCountDoseOnFormChange, strengthClassChanged, classCodeOrigin, doseCountKey, doseCountChanged } from '../treatmentSetup'

// Mounjaro 2,5 mg dose única: 5 mg/mL × 0,5 mL (sidecar: d=5, u=mg/ml, lv=0,5, dd=[]).
const ENTRY = { d: 5, u: 'mg/ml', lv: 0.5, amb: false, dd: [] as number[] }
const OK = {
  before: { presentation: 'comprimido', dosage_per_pill: 2.5, dosage_unit: 'mg' },
  after: { presentation: 'injetavel', dosage_per_pill: 5, dosage_unit: 'mg/ml' },
  protocol: { dosage_per_intake: 1, intake_unit: null },
  entries: [ENTRY],
  hasTitration: false,
}

describe('convertCountDoseOnFormChange — B3 (PO-135-2)', () => {
  it('4 condições ⇒ N × força na unidade da caixa', () => {
    expect(convertCountDoseOnFormChange(OK)).toEqual({ dose: 2.5, intakeUnit: 'mg' })
  })
  it.each([
    ['escada de titulação', { hasTitration: true }],
    ['tratamento já tem unidade', { protocol: { dosage_per_intake: 1, intake_unit: 'mg' } }],
    ['antes não era sólido', { before: { ...OK.before, presentation: 'liquido' } }],
    ['depois não é injetável', { after: { ...OK.after, presentation: 'liquido' } }],
    ['caneta multidose (mostrador)', { entries: [{ ...ENTRY, dd: [2.5, 5] }] }],
    ['sem volume do rótulo', { entries: [{ ...ENTRY, lv: null }] }],
    ['força ambígua', { entries: [{ ...ENTRY, amb: true, d: null }] }],
    ['sem registro / sidecar', { entries: [] }],
    ['N × força ≠ dose da caixa', { protocol: { dosage_per_intake: 2, intake_unit: null } }],
    ['unidade da força antes ≠ da caixa', { before: { ...OK.before, dosage_unit: 'mcg' } }],
    ['dose 0', { protocol: { dosage_per_intake: 0, intake_unit: null } }],
    ['dose vazia', { protocol: { dosage_per_intake: '', intake_unit: null } }],
    ['força antes nula', { before: { ...OK.before, dosage_per_pill: null } }],
    ['concentração depois zero', { after: { ...OK.after, dosage_per_pill: 0 } }],
  ])('%s ⇒ null', (_label, patch) => {
    expect(convertCountDoseOnFormChange({ ...OK, ...(patch as object) })).toBeNull()
  })
  describe('mesma concentração em volumes diferentes (enoxaparina 100 mg/mL)', () => {
    const syringes = [0.2, 0.4, 0.8].map((lv) => ({ d: 100, u: 'mg/ml', lv, amb: false, dd: [] as number[] }))
    const enox = (mg: number, volume: number | null) => ({
      ...OK,
      before: { ...OK.before, dosage_per_pill: mg },
      after: { presentation: 'injetavel', dosage_per_pill: 100, dosage_unit: 'mg/ml', concentration_volume_ml: volume },
      entries: syringes,
    })
    it('volume salvo escolhe a seringa: 80 mg / 0,8 mL', () => {
      expect(convertCountDoseOnFormChange(enox(80, 0.8))).toEqual({ dose: 80, intakeUnit: 'mg' })
    })
    it('20 mg com seringa de 0,8 mL salva ⇒ null (não propõe dose de outra caixa)', () => {
      expect(convertCountDoseOnFormChange(enox(20, 0.8))).toBeNull()
    })
    it('sem volume salvo e várias seringas ⇒ null (falha fechada)', () => {
      expect(convertCountDoseOnFormChange(enox(40, null))).toBeNull()
    })
    it('caixa ambígua de mesma concentração ⇒ null', () => {
      expect(convertCountDoseOnFormChange({ ...OK, entries: [{ ...ENTRY, amb: true }] })).toBeNull()
    })
  })
  it('float: 3 × 0,8333… bate com 2,5 sem resíduo', () => {
    expect(convertCountDoseOnFormChange({ ...OK, before: { ...OK.before, dosage_per_pill: 0.8333333333 }, protocol: { dosage_per_intake: 3, intake_unit: null } })).toEqual({ dose: 2.5, intakeUnit: 'mg' })
  })
  it('propriedade: fora da forma sólida→injetável, nunca converte', () => {
    const forms = ['comprimido', 'capsula', 'liquido', 'injetavel', 'pomada', 'spray', 'outro', null]
    fc.assert(
      fc.property(fc.constantFrom(...forms), fc.constantFrom(...forms), fc.double({ min: 0.01, max: 50, noNaN: true }), (b, a, n) => {
        const solidToPen = (b === 'comprimido' || b === 'capsula') && a === 'injetavel'
        const out = convertCountDoseOnFormChange({ ...OK, before: { ...OK.before, presentation: b }, after: { ...OK.after, presentation: a }, protocol: { dosage_per_intake: n, intake_unit: null } })
        return solidToPen || out === null
      }),
    )
  })
  it('propriedade: quando converte, a massa é exatamente a da caixa', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 50, noNaN: true }), fc.double({ min: 0.01, max: 50, noNaN: true }), (n, s) => {
        const out = convertCountDoseOnFormChange({ ...OK, before: { ...OK.before, dosage_per_pill: s }, protocol: { dosage_per_intake: n, intake_unit: null } })
        return out === null || out.dose === 2.5
      }),
    )
  })
})

describe('strengthClassChanged — B4 (PO-135-3)', () => {
  it.each([
    ['mg', 'mg/ml', true],
    ['ui', 'mg/ml', true],
    ['mg/ml', 'mg', true],
    ['mg', 'mg', false],
    ['mg', 'mcg', false],
    ['mg/ml', 'ui/ml', false],
    [null, 'mg/ml', false],
    ['mg', null, false],
  ])('%s → %s = %s', (a, b, expected) => {
    expect(strengthClassChanged(a, b)).toBe(expected)
  })
})

describe('classCodeOrigin — C6 (PO-135-9)', () => {
  it('Tizerc/Monjauro: código curado sem descrição ⇒ curado', () => {
    expect(classCodeOrigin({ therapeutic_class_code: 'A10S', therapeutic_class: null })).toBe('curado')
    expect(classCodeOrigin({ therapeutic_class_code: 'A10S', therapeutic_class: '  ' })).toBe('curado')
  })
  it('código com descrição ⇒ catálogo; sem código ⇒ null', () => {
    expect(classCodeOrigin({ therapeutic_class_code: 'A10S', therapeutic_class: 'Antidiabéticos' })).toBe('catalogo')
    expect(classCodeOrigin({ therapeutic_class_code: null, therapeutic_class: 'X' })).toBeNull()
    expect(classCodeOrigin(null)).toBeNull()
  })
})

import { entriesHaveDose } from '../treatmentSetup'
import { strengthEntriesAtPosition } from '../cmed/cmedStrengths'

describe('entriesHaveDose — C5 (PO-135-8)', () => {
  // Mounjaro: 2,5 / 5 / 7,5 mg em 0,5 mL (d = mg/mL).
  const mounjaro = [2.5, 5, 7.5].map((mg) => ({ d: mg * 2, u: 'mg/ml', lv: 0.5, amb: false, dd: [] as number[] }))
  it('Mounjaro "1 mg": nenhuma caixa ⇒ false (a dose vem primeiro)', () => {
    expect(entriesHaveDose(mounjaro, 1, 'mg')).toBe(false)
  })
  it('Mounjaro "5 mg": há caixa ⇒ true', () => {
    expect(entriesHaveDose(mounjaro, 5, 'mg')).toBe(true)
  })
  it('multidose pelo mostrador', () => {
    expect(entriesHaveDose([{ d: 1.34, u: 'mg/ml', lv: null, amb: false, dd: [0.25, 0.5] }], 0.5, 'mg')).toBe(true)
  })
  it('multidose em mg/mL não casa dose em UI (nem insulina em UI/mL casa mg)', () => {
    expect(entriesHaveDose([{ d: 1.34, u: 'mg/ml', lv: null, amb: false, dd: [0.25, 0.5, 1] }], 1, 'UI')).toBe(false)
    expect(entriesHaveDose([{ d: 100, u: 'ui/ml', lv: null, amb: false, dd: [1, 2, 5] }], 5, 'mg')).toBe(false)
    expect(entriesHaveDose([{ d: 100, u: 'ui/ml', lv: null, amb: false, dd: [1, 2, 5] }], 5, 'UI')).toBe(true)
  })
  it.each([[null, 'mg'], [0, 'mg'], [5, null], [5, 'gotas']])('dose %s %s ⇒ false', (d, u) => {
    expect(entriesHaveDose(mounjaro, d as any, u as any)).toBe(false)
  })
})

describe('strengthEntriesAtPosition — C1 (PO-135-7)', () => {
  const dict = { u: ['mg/ml'], ds: [], f: ['injetavel'], c: [], l: [], iu: [] }
  const tuple = (d: number, r: string) => [d, 0, null, 0, null, null, r, 0.5, 0, null, []]
  const strengths = { version: 'v', medCount: 3, dict, items: [[tuple(5, 'R1'), tuple(10, 'R1')], [tuple(5, 'R1'), tuple(5, 'R2')], null] } as any
  it('bucket de um registro ⇒ forças dele', () => {
    expect(strengthEntriesAtPosition(strengths, 0).map((e) => [e.d, e.r])).toEqual([[5, 'R1'], [10, 'R1']])
  })
  it('vários registros, bucket vazio ou posição inválida ⇒ []', () => {
    expect(strengthEntriesAtPosition(strengths, 1)).toEqual([])
    expect(strengthEntriesAtPosition(strengths, 2)).toEqual([])
    expect(strengthEntriesAtPosition(strengths, -1)).toEqual([])
    expect(strengthEntriesAtPosition(strengths, null)).toEqual([])
  })
})

describe('doseCountKey / doseCountChanged', () => {
  describe('doseCountKey', () => {
    it.each([
      ['comprimido', undefined, 'solido'],
      ['capsula', 'mg', 'solido'],
      ['pomada', undefined, 'topico'],
      ['spray', 'un', 'topico'],
      ['outro', null, 'topico'],
      [null, undefined, 'topico'],
      [undefined, undefined, 'topico'],
      ['', undefined, 'topico'],
      ['liquido', 'mg/ml', 'liquido'],
      ['liquido', 'ui/ml', 'liquido'],
      ['liquido', null, 'liquido'],
      ['injetavel', 'mg', 'injetavel:aplicacao'],
      ['injetavel', 'mcg', 'injetavel:aplicacao'],
      ['injetavel', 'ui', 'injetavel:aplicacao'],
      ['injetavel', 'UI', 'injetavel:aplicacao'],
      ['injetavel', 'mg/ml', 'injetavel:mg'],
      ['injetavel', 'mg/mL', 'injetavel:mg'],
      ['injetavel', 'ui/ml', 'injetavel:UI'],
      ['injetavel', 'UI/mL', 'injetavel:UI'],
      ['injetavel', null, null],
      ['injetavel', undefined, null],
      ['injetavel', '', null],
      ['injetavel', 'g', null],
      ['injetavel', 'un', null],
      ['adesivo', 'mg', null],
    ])('(%s, %s) ⇒ %s', (presentation, dosageUnit, expected) => {
      expect(doseCountKey(presentation, dosageUnit)).toBe(expected)
    })
  })

  describe('doseCountChanged', () => {
    it('trocas silenciosas devolvem false', () => {
      expect(doseCountChanged({ presentation: 'comprimido', dosage_unit: 'mg' }, { presentation: 'capsula', dosage_unit: 'mg' })).toBe(false)
      expect(doseCountChanged({ presentation: 'capsula', dosage_unit: 'mcg' }, { presentation: 'comprimido', dosage_unit: 'mg' })).toBe(false)

      const topical = ['pomada', 'spray', 'outro', null] as const
      for (const a of topical) {
        for (const b of topical) {
          expect(doseCountChanged({ presentation: a }, { presentation: b })).toBe(false)
        }
      }

      expect(doseCountChanged({ presentation: 'liquido', dosage_unit: 'mg/ml' }, { presentation: 'liquido', dosage_unit: 'ui/ml' })).toBe(false)
      expect(doseCountChanged({ presentation: 'liquido', dosage_unit: 'ui/ml' }, { presentation: 'liquido', dosage_unit: 'mg/ml' })).toBe(false)

      const injInteiro = ['mg', 'mcg', 'ui'] as const
      for (const a of injInteiro) {
        for (const b of injInteiro) {
          expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: a }, { presentation: 'injetavel', dosage_unit: b })).toBe(false)
        }
      }

      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg/ml' }, { presentation: 'injetavel', dosage_unit: 'mg/ml' })).toBe(false)

      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: null }, { presentation: 'injetavel', dosage_unit: null })).toBe(false)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'g' }, { presentation: 'injetavel', dosage_unit: 'g' })).toBe(false)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'un' }, { presentation: 'injetavel', dosage_unit: 'un' })).toBe(false)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: ' G ' }, { presentation: 'injetavel', dosage_unit: 'g' })).toBe(false)
      expect(doseCountChanged({ presentation: 'adesivo', dosage_unit: 'mg' }, { presentation: 'adesivo', dosage_unit: 'mg' })).toBe(false)
    })

    it('mudanças de família ou casos indetermináveis devolvem true', () => {
      expect(doseCountChanged({ presentation: 'comprimido', dosage_unit: 'mg' }, { presentation: 'liquido', dosage_unit: 'mg/ml' })).toBe(true)
      expect(doseCountChanged({ presentation: 'liquido', dosage_unit: 'mg/ml' }, { presentation: 'comprimido', dosage_unit: 'mg' })).toBe(true)

      expect(doseCountChanged({ presentation: 'comprimido', dosage_unit: 'mg' }, { presentation: 'injetavel', dosage_unit: 'mg' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg' }, { presentation: 'comprimido', dosage_unit: 'mg' })).toBe(true)
      expect(doseCountChanged({ presentation: 'comprimido', dosage_unit: 'mg' }, { presentation: 'injetavel', dosage_unit: 'mg/ml' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg/ml' }, { presentation: 'comprimido', dosage_unit: 'mg' })).toBe(true)

      expect(doseCountChanged({ presentation: 'liquido', dosage_unit: 'mg/ml' }, { presentation: 'injetavel', dosage_unit: 'mg/ml' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg/ml' }, { presentation: 'liquido', dosage_unit: 'mg/ml' })).toBe(true)

      expect(doseCountChanged({ presentation: 'spray', dosage_unit: 'un' }, { presentation: 'comprimido', dosage_unit: 'mg' })).toBe(true)
      expect(doseCountChanged({ presentation: 'comprimido', dosage_unit: 'mg' }, { presentation: 'spray', dosage_unit: 'un' })).toBe(true)

      for (const other of ['pomada', 'spray', 'outro', null] as const) {
        expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg' }, { presentation: other })).toBe(true)
        expect(doseCountChanged({ presentation: other }, { presentation: 'injetavel', dosage_unit: 'mg' })).toBe(true)
      }

      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg' }, { presentation: 'injetavel', dosage_unit: 'mg/ml' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg/ml' }, { presentation: 'injetavel', dosage_unit: 'mg' })).toBe(true)

      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg/ml' }, { presentation: 'injetavel', dosage_unit: 'ui/ml' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'ui/ml' }, { presentation: 'injetavel', dosage_unit: 'mg/ml' })).toBe(true)

      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: null }, { presentation: 'injetavel', dosage_unit: 'mg' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'mg' }, { presentation: 'injetavel', dosage_unit: null })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'g' }, { presentation: 'injetavel', dosage_unit: 'un' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'un' }, { presentation: 'injetavel', dosage_unit: 'g' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: 'g' }, { presentation: 'injetavel', dosage_unit: 'mg' })).toBe(true)
      expect(doseCountChanged({ presentation: 'injetavel', dosage_unit: null }, { presentation: 'injetavel', dosage_unit: 'g' })).toBe(true)

      expect(doseCountChanged({ presentation: 'adesivo', dosage_unit: 'mg' }, { presentation: 'comprimido', dosage_unit: 'mg' })).toBe(true)
      expect(doseCountChanged({ presentation: 'comprimido', dosage_unit: 'mg' }, { presentation: 'adesivo', dosage_unit: 'mg' })).toBe(true)

      expect(doseCountChanged(null, { presentation: 'comprimido', dosage_unit: 'mg' })).toBe(true)
      expect(doseCountChanged({ presentation: 'comprimido', dosage_unit: 'mg' }, null)).toBe(true)
      expect(doseCountChanged(undefined, { presentation: 'comprimido', dosage_unit: 'mg' })).toBe(true)
      expect(doseCountChanged({ presentation: 'comprimido', dosage_unit: 'mg' }, undefined)).toBe(true)
    })
  })
})
