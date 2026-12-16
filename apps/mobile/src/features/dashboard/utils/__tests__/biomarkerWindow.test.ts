// biomarkerWindow.test.ts — janelas 7d · 30d · Tratamento das linhas de glicemia/PA da Hoje.
import { describe, it, expect, afterEach } from '@jest/globals'
import { biomarkerPoints, biomarkerWindowFrom, defaultBiomarkerWindow, pointsInWindow } from '../biomarkerWindow'

const TZ = 'America/Sao_Paulo'
const TODAY = '2026-12-16'
const row = (iso: string, value = 120, value_secondary: number | null = null) => ({ measured_at: iso, value, value_secondary })

describe('biomarkerWindow', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('pontos: dia local do usuário, fração do dia, ordem crescente, descarta inválidos', () => {
    const pts = biomarkerPoints(
      [row('2026-12-16T02:30:00Z', 110), row('2026-12-10T15:00:00Z', 130, 85), { measured_at: '', value: 1 }, row('2026-12-11T12:00:00Z', NaN)],
      TZ
    )
    expect(pts.map((p) => p.day)).toEqual(['2026-12-10', '2026-12-15'])
    expect(pts[0].secondary).toBe(85)
    expect(pts[1].frac).toBeCloseTo((23 * 60 + 30) / 1440)
  })

  it('limites das janelas iguais aos do peso', () => {
    expect(biomarkerWindowFrom('7d', TODAY, null, null)).toBe('2026-12-10')
    expect(biomarkerWindowFrom('30d', TODAY, null, null)).toBe('2026-11-17')
    expect(biomarkerWindowFrom('treatment', TODAY, '2026-06-01', '2026-05-20')).toBe('2026-06-01')
  })

  it('Tratamento sem início usa a 1ª leitura; início futuro é ignorado', () => {
    expect(biomarkerWindowFrom('treatment', TODAY, null, '2026-08-01')).toBe('2026-08-01')
    expect(biomarkerWindowFrom('treatment', TODAY, '2027-01-01', null)).toBe('2026-11-17')
  })

  it('janela inicial: 30d com ≥2 leituras recentes; senão Tratamento (histórico antigo)', () => {
    expect(defaultBiomarkerWindow([{ day: '2026-12-01' }, { day: '2026-12-15' }], TODAY)).toBe('30d')
    expect(defaultBiomarkerWindow([{ day: '2026-12-15' }, { day: '2026-09-01' }], TODAY)).toBe('treatment')
    expect(defaultBiomarkerWindow([], TODAY)).toBe('treatment')
  })

  it('recorte inclui as pontas', () => {
    const pts = biomarkerPoints([row('2026-12-10T15:00:00Z'), row('2026-12-09T15:00:00Z'), row('2026-12-16T15:00:00Z')], TZ)
    expect(pointsInWindow(pts, '2026-12-10', TODAY).map((p) => p.day)).toEqual(['2026-12-10', '2026-12-16'])
  })
})
