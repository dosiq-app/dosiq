import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { formatIntakeDose } from '../../utils/doseUnit'
import { penDeviceOf, checkDosePlausibility } from '../treatmentSetup'

const OZEMPIC = { presentation: 'injetavel', dosage_per_pill: 1.34, dosage_unit: 'mg/ml', units_per_ml: null }
const MOUNJARO = { presentation: 'injetavel', dosage_per_pill: 10, dosage_unit: 'mg/ml', units_per_ml: null }
const FRASCO = { presentation: 'injetavel', dosage_per_pill: 100, dosage_unit: 'ui/ml', units_per_ml: 100 }

const dial = { d: 1.34, u: 'mg/ml', lv: null, dd: [0.25, 0.5, 1] }
const single = { d: 10, u: 'mg/ml', lv: 0.5, dd: [] }
const vial = { d: 100, u: 'ui/ml', lv: null, dd: [] }

describe('penDeviceOf (PO-135-13)', () => {
  it('caneta multidose, uso único e frasco pelo catálogo', () => {
    expect(penDeviceOf(OZEMPIC, [dial])).toBe('caneta_multi')
    expect(penDeviceOf(MOUNJARO, [single])).toBe('caneta_unica')
    expect(penDeviceOf(FRASCO, [vial])).toBe('frasco')
  })
  it('desconhecido sem catálogo, fora de injetável ou forças discordantes', () => {
    expect(penDeviceOf(OZEMPIC, null)).toBeNull()
    expect(penDeviceOf(OZEMPIC, [])).toBeNull()
    expect(penDeviceOf({ ...OZEMPIC, presentation: 'liquido' }, [dial])).toBeNull()
    expect(penDeviceOf({ ...OZEMPIC, dosage_per_pill: 7 }, [dial, vial])).toBeNull()
    expect(penDeviceOf(null, [dial])).toBeNull()
  })
  it('concentração sem casar mas forças concordantes ⇒ decide', () => {
    expect(penDeviceOf({ ...MOUNJARO, dosage_per_pill: null }, [single, { ...single, d: 5 }])).toBe('caneta_unica')
  })
})

describe('formatIntakeDose com dispositivo (PO-135-13)', () => {
  it('caneta não mostra mL; frasco mostra', () => {
    expect(formatIntakeDose(0.5, 'mg', OZEMPIC, { device: 'caneta_multi' })).toBe(formatIntakeDose(0.5, 'mg', OZEMPIC).replace(/ \(≈.*\)$/, ''))
    expect(formatIntakeDose(0.5, 'mg', OZEMPIC, { device: 'caneta_multi' })).not.toMatch(/mL/)
    expect(formatIntakeDose(2.5, 'mg', MOUNJARO, { device: 'caneta_unica' })).not.toMatch(/mL/)
    expect(formatIntakeDose(10, 'UI', FRASCO, { device: 'frasco' })).toMatch(/≈ .*mL/)
  })
  it('sem dispositivo ou null ⇒ saída idêntica à de hoje (relatório, chatbot, QR)', () => {
    const units = fc.constantFrom('mg', 'UI', 'gotas', 'ml', null)
    const meds = fc.constantFrom(OZEMPIC, MOUNJARO, FRASCO, { presentation: 'comprimido', dosage_per_pill: 50, dosage_unit: 'mg' }, null)
    fc.assert(
      fc.property(fc.double({ min: 0, max: 500, noNaN: true }), units, meds, fc.constantFrom(undefined, null, 'frasco'), (q, u, m, device) => {
        const opts = device === undefined ? undefined : { device: device as 'frasco' | null }
        expect(formatIntakeDose(q, u, m as never, opts)).toBe(formatIntakeDose(q, u, m as never))
      }),
    )
  })
})

describe('aviso single_use_pen_partial (PO-135-14)', () => {
  const kinds = (input: Parameters<typeof checkDosePlausibility>[0]) => checkDosePlausibility(input).map((w) => w.kind)
  it('#3: 15 mg, dose 2,5 ⇒ avisa, sem bloquear', () => {
    const w = checkDosePlausibility({ dose: 2.5, doseUnit: 'mg', presentation: 'injetavel', penContent: 15, denominatorMl: 0.5, penDevice: 'caneta_unica' })
    expect(w.map((x) => x.kind)).toEqual(['single_use_pen_partial'])
    expect(w[0].message).not.toMatch(/divid|metade|parte|fracion/i)
  })
  it('#9: 15 mg, dose 0,334 ⇒ só o "parece mL" (um aviso)', () => {
    expect(kinds({ dose: 0.334, doseUnit: 'mg', presentation: 'injetavel', penContent: 15, denominatorMl: 0.5, penDevice: 'caneta_unica' })).toEqual(['looks_like_ml'])
  })
  it('sem aviso: dose = caneta (float), multidose, sem dispositivo, dose vazia/0, sem unidade, caneta nula', () => {
    const base = { doseUnit: 'mg', presentation: 'injetavel', denominatorMl: 0.6, penDevice: 'caneta_unica' as const }
    expect(kinds({ ...base, dose: 5, penContent: 8.333333333333 * 0.6 })).toEqual([])
    expect(kinds({ ...base, dose: 2.5, penContent: 15, penDevice: 'caneta_multi' })).toEqual([])
    expect(kinds({ ...base, dose: 2.5, penContent: 15, penDevice: null })).toEqual([])
    expect(kinds({ ...base, dose: '', penContent: 15 })).toEqual([])
    expect(kinds({ ...base, dose: 0, penContent: 15 })).toEqual([])
    expect(kinds({ ...base, dose: 2, doseUnit: '', penContent: 15 })).not.toContain('single_use_pen_partial')
    expect(kinds({ ...base, dose: 0.5, doseUnit: 'ml', penContent: 15 })).not.toContain('single_use_pen_partial')
    expect(kinds({ ...base, dose: 5, doseUnit: 'gotas', penContent: 15 })).not.toContain('single_use_pen_partial')
    expect(kinds({ ...base, dose: 2.5, penContent: null })).toEqual([])
  })
})
