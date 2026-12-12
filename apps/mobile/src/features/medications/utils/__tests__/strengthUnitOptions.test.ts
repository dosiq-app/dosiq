// strengthUnitOptions — spec 141 (RC3 R5): com uso respondido, só as unidades do modo.
import { describe, it, expect } from '@jest/globals'
import { strengthUnitOptions } from '../strengthUnitOptions'
import { normalizeConcentration } from '../medicineDraftValues'

const values = (o: { value: string }[]) => o.map((x) => x.value)

describe('strengthUnitOptions × uso do injetável', () => {
  it('inteiro: mg, mcg, UI', () => {
    expect(strengthUnitOptions('injetavel', null, 'inteiro')).toEqual([
      { value: 'mg', label: 'mg' }, { value: 'mcg', label: 'mcg' }, { value: 'ui', label: 'UI' },
    ])
  })
  it('divide: mg/mL e UI/mL', () => {
    expect(values(strengthUnitOptions('injetavel', null, 'divide'))).toEqual(['mg/ml', 'ui/ml'])
  })
  it('com uso, unidade atual de outro modo NÃO é reanexada', () => {
    expect(values(strengthUnitOptions('injetavel', 'mg/ml', 'inteiro'))).toEqual(['mg', 'mcg', 'ui'])
    expect(values(strengthUnitOptions('injetavel', 'mcg', 'divide'))).toEqual(['mg/ml', 'ui/ml'])
  })
  it('sem uso (scan/busca/legado): as 4 de hoje, e a atual fora da lista entra', () => {
    expect(values(strengthUnitOptions('injetavel', null))).toEqual(['mg/ml', 'ui/ml', 'mg', 'ui'])
    expect(values(strengthUnitOptions('injetavel', 'mcg'))).toEqual(['mg/ml', 'ui/ml', 'mg', 'ui', 'mcg'])
  })
})

describe('divide 15 mg / 0,5 mL (PO-141-4)', () => {
  it('normaliza para 30 mg/mL com volume 0,5', () => {
    const n = normalizeConcentration({ dosage_per_pill: '15', dosage_unit: 'mg/ml', concentration_volume_ml: '0.5' })
    expect(Number(n.dosage_per_pill)).toBe(30)
    expect(Number(n.concentration_volume_ml)).toBe(0.5)
  })
})
