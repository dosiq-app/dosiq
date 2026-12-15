// daysDifference conta dias de CALENDÁRIO: a troca de horário de verão (dia de 23h/25h) no fuso do
// processo não pode somar nem tirar um dia.
import { describe, it, expect, afterEach } from 'vitest'
import { daysDifference } from '../dateUtils'

const ORIGINAL_TZ = process.env.TZ

afterEach(() => {
  // `process.env.TZ = undefined` grava a string "undefined": sem TZ original, apaga.
  if (ORIGINAL_TZ === undefined) delete process.env.TZ
  else process.env.TZ = ORIGINAL_TZ
})

describe('daysDifference em fuso com horário de verão', () => {
  it.each([
    ['Europe/Lisbon', '2026-10-02', '2026-11-13', 42], // atravessa o fim do verão (25/10, dia de 25h)
    ['Europe/Lisbon', '2026-03-20', '2026-04-10', 21], // atravessa o início do verão (29/03, dia de 23h)
    ['America/New_York', '2026-10-14', '2026-11-13', 30], // fim do verão nos EUA (01/11)
    ['America/Sao_Paulo', '2026-10-02', '2026-11-13', 42], // sem horário de verão: referência
  ])('%s: %s → %s = %i dias', (tz, a, b, expected) => {
    process.env.TZ = tz
    expect(daysDifference(a, b)).toBe(expected)
    expect(daysDifference(b, a)).toBe(-expected)
  })

  it('preserva o arredondamento para cima com hora (fim de dia 23:59:59 conta o dia)', () => {
    process.env.TZ = 'Europe/Lisbon'
    const start = new Date(2026, 9, 20, 0, 0, 0)
    const end = new Date(2026, 9, 29, 23, 59, 59)
    expect(daysDifference(start, end)).toBe(10)
  })
})
