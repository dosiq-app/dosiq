import { describe, expect, it } from 'vitest'
import { buildActiveIngredientIndex, suggestActiveIngredients, activeIngredientFuzzyThreshold } from '../nameMatch'

// Recorte real da base ANVISA simples (combos com "; " e o mesmo ativo em vários produtos).
const ITEMS = [
  { name: 'Mounjaro', activeIngredient: 'Tirzepatida' },
  { name: 'Zepbound', activeIngredient: 'tirzepatida' },
  { name: 'Ozempic', activeIngredient: 'Semaglutida' },
  { name: 'Wegovy', activeIngredient: 'semaglutida' },
  { name: 'Rybelsus', activeIngredient: 'Semaglutida' },
  { name: 'Decadron', activeIngredient: 'Dexametasona' },
  { name: 'Tobradex', activeIngredient: 'Dexametasona; Tobramicina' },
  { name: 'Celestone', activeIngredient: 'Betametasona' },
  { name: 'Avastin', activeIngredient: 'Bevacizumabe' },
  { name: 'Fasenra', activeIngredient: 'Benralizumabe' },
  { name: 'Sem ativo', activeIngredient: null },
]

const index = buildActiveIngredientIndex(ITEMS)
const all = (q: string) => {
  const r = suggestActiveIngredients(index, q, 5)
  return [...r.exact, ...r.approx]
}

describe('suggestActiveIngredients — modo só-princípio-ativo (spec 141, PO-141-7)', () => {
  it('índice de moléculas únicas: o mesmo ativo em vários produtos entra uma vez', () => {
    expect(index.items.filter((i) => i.toLowerCase() === 'tirzepatida')).toHaveLength(1)
    expect(index.items.filter((i) => i.toLowerCase() === 'semaglutida')).toHaveLength(1)
    expect(index.items).not.toContain(null)
  })

  it('"Tizerpartida" (distância 3) sugere Tirzepatida uma única vez, como aproximada', () => {
    const r = suggestActiveIngredients(index, 'Tizerpartida', 5)
    expect(r.exact).toEqual([])
    expect(r.approx).toEqual(['Tirzepatida'])
  })

  it('prefixo: "tirzep" e "semaglu"', () => {
    expect(all('tirzep')).toEqual(['Tirzepatida'])
    expect(all('semaglu')).toEqual(['Semaglutida'])
  })

  it('molécula digitada certa não aciona o fuzzy: "dexametasona" não sugere betametasona', () => {
    const r = all('dexametasona')
    expect(r).toContain('Dexametasona')
    expect(r).not.toContain('Dexametasona; Tobramicina')
    expect(r).not.toContain('Betametasona')
  })

  it('aproximadas ordenadas pela distância', () => {
    // "bevacizumabi": bevacizumabe a 1, benralizumabe a 4 (fora) — só a mais próxima
    expect(all('bevacizumabi')).toEqual(['Bevacizumabe'])
    // "benacizumabe": bevacizumabe a 1, benralizumabe a 2 ⇒ nessa ordem
    expect(all('benacizumabe')).toEqual(['Bevacizumabe', 'Benralizumabe'])
  })

  it('limiar: 3 só com palavra ≥ 11 letras; abaixo segue o da 119', () => {
    expect(activeIngredientFuzzyThreshold(11)).toBe(3)
    expect(activeIngredientFuzzyThreshold(10)).toBe(2)
    expect(activeIngredientFuzzyThreshold(8)).toBe(1)
  })

  it('texto curto, vazio, nulo, índice vazio ou limite 0 ⇒ nada', () => {
    for (const q of ['', 'ti', null, undefined]) expect(all(q as any)).toEqual([])
    expect(suggestActiveIngredients(null, 'tirzep', 5)).toEqual({ exact: [], approx: [] })
    expect(suggestActiveIngredients(buildActiveIngredientIndex([]), 'tirzep', 5)).toEqual({ exact: [], approx: [] })
    expect(suggestActiveIngredients(index, 'tirzep', 0)).toEqual({ exact: [], approx: [] })
  })

  it('limite de 5', () => {
    const many = buildActiveIngredientIndex(Array.from({ length: 9 }, (_, i) => ({ activeIngredient: `Acido ${i}` })))
    expect([...suggestActiveIngredients(many, 'acido', 5).exact]).toHaveLength(5)
  })
})

describe('associações viram moléculas', () => {
  it('quebra "A; B" e "A + B" e deduplica', () => {
    const index = buildActiveIngredientIndex([
      { activeIngredient: 'Fenilalanina; Tirosina; Glicina' },
      { activeIngredient: 'Tirofibana' },
      { activeIngredient: 'Tirosina + Leucina' },
    ] as never)
    expect(index.items).toEqual(['Fenilalanina', 'Tirosina', 'Glicina', 'Tirofibana', 'Leucina'])
    const out = suggestActiveIngredients(index, 'Tir')
    expect([...out.exact, ...out.approx]).toEqual(['Tirosina', 'Tirofibana'])
  })
})

describe('ordem do prefixo', () => {
  it('quem começa com o digitado vem antes de palavra do meio', () => {
    const index = buildActiveIngredientIndex([
      { activeIngredient: 'Cloridrato de Tirofiban' },
      { activeIngredient: 'Tirzepatida' },
    ] as never)
    expect(suggestActiveIngredients(index, 'Tir').exact).toEqual(['Tirzepatida', 'Cloridrato de Tirofiban'])
  })
})
