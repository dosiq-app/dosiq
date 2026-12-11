import { afterEach, describe, expect, it, vi } from 'vitest'
import { BODY_MAX, TITLE_MAX, buildReportCopy, firstNameOf, listNames } from '../buildReportCopy'
import type { TimingShift } from '../reportDetectors'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

const H1: TimingShift = { protocolId: 'p1', medicineName: 'Losartana', scheduleTime: '20:00', proposedTime: '21:45', direction: 'later', samples: 20, due: 25 }
const H2: TimingShift = { ...H1, medicineName: 'Metformina', scheduleTime: '08:00', proposedTime: '06:45', direction: 'earlier' }

describe('firstNameOf', () => {
  it.each([
    ['Ana Maria Souza', 'Ana'],
    ['  Bia  ', 'Bia'],
    ['', null],
    ['   ', null],
    [null, null],
    [undefined, null],
  ])('%j ⇒ %j', (input, out) => expect(firstNameOf(input)).toBe(out))
})

describe('listNames', () => {
  it('máx. 2 nomes + "e mais N", sem repetir', () => {
    expect(listNames(['A'])).toBe('A')
    expect(listNames(['A', 'A', 'B'])).toBe('A e B')
    expect(listNames(['A', 'B', 'C', 'D'])).toBe('A, B e mais 2')
  })
})

describe('matriz — diário', () => {
  it('D1', () => {
    expect(buildReportCopy({ kind: 'daily', missed: [{ medicineName: 'Losartana', scheduleTime: '20:00' }] })).toEqual({
      title: 'Revisar: 1 dose de ontem',
      body: 'Losartana, 20:00, sem registro. Toque para revisar.',
    })
  })
  it('D2', () => {
    const missed = [
      { medicineName: 'Metformina', scheduleTime: '20:00' },
      { medicineName: 'Metformina', scheduleTime: '08:00' },
    ]
    expect(buildReportCopy({ kind: 'daily', missed })).toEqual({
      title: 'Revisar: 2 doses de ontem',
      body: 'Metformina, 08:00 e 20:00, sem registro. Toque para revisar.',
    })
  })
  it('D3', () => {
    const missed = [
      { medicineName: 'Losartana', scheduleTime: '20:00' },
      { medicineName: 'Metformina', scheduleTime: '08:00' },
    ]
    expect(buildReportCopy({ kind: 'daily', missed })?.body).toBe('Losartana e Metformina, sem registro. Toque para revisar.')
  })
  it('D4', () => {
    const missed = ['Losartana', 'Metformina', 'Atorvastatina', 'Levotiroxina'].map((m) => ({ medicineName: m, scheduleTime: '08:00' }))
    expect(buildReportCopy({ kind: 'daily', missed })).toEqual({
      title: 'Revisar: 4 doses de ontem',
      body: 'Losartana, Metformina e mais 2, sem registro. Toque para revisar.',
    })
  })
  it('D5: nada sem registro ⇒ não envia', () => {
    expect(buildReportCopy({ kind: 'daily', missed: [] })).toBeNull()
  })
  it('título sem nome do paciente', () => {
    expect(buildReportCopy({ kind: 'daily', missed: [{ medicineName: 'Losartana', scheduleTime: '20:00' }] })?.title).toBe(
      'Revisar: 1 dose de ontem'
    )
  })
})

describe('matriz — semanal', () => {
  it('H1', () => {
    expect(buildReportCopy({ kind: 'weekly_timing', shift: H1, canPrefill: true })).toEqual({
      title: 'Revisar: horário de Losartana',
      body: 'Nas últimas 4 semanas você registrou por volta de 21:45. Quer ajustar o horário?',
    })
  })
  it('H2', () => {
    expect(buildReportCopy({ kind: 'weekly_timing', shift: H2, canPrefill: true })).toEqual({
      title: 'Revisar: horário de Metformina',
      body: 'Nas últimas 4 semanas você registrou por volta de 06:45. Quer ajustar o horário?',
    })
  })
  it('H em app antigo ⇒ "Quer revisar o horário?" (matriz §4)', () => {
    expect(buildReportCopy({ kind: 'weekly_timing', shift: H1, canPrefill: false })?.body).toBe(
      'Nas últimas 4 semanas você registrou por volta de 21:45. Quer revisar o horário?'
    )
  })
  it('L1', () => {
    expect(buildReportCopy({ kind: 'weekly_gaps', gaps: { kind: 'shift', shift: 'night', missed: 3, due: 5, protocolId: 'p1' } })).toEqual({
      title: 'Revisar: doses da noite',
      body: '3 de 5 doses da noite ficaram sem registro nesta semana. Quer revisar o horário?',
    })
  })
  it('L2', () => {
    expect(
      buildReportCopy({ kind: 'weekly_gaps', gaps: { kind: 'medicine', medicineName: 'Atorvastatina', missed: 3, due: 7, protocolId: 'p1' } })
    ).toEqual({
      title: 'Revisar: Atorvastatina nesta semana',
      body: '3 de 7 doses de Atorvastatina ficaram sem registro. Quer revisar o horário?',
    })
  })
})

describe('matriz — mensal', () => {
  it('M1', () => {
    expect(buildReportCopy({ kind: 'monthly', monthKey: '2026-11', taken: 52, due: 60, measures: 0 })).toEqual({
      title: 'Resumo de novembro',
      body: '52 de 60 doses registradas como tomadas. Relatório pronto para compartilhar com quem te acompanha.',
    })
  })
  it('M2', () => {
    expect(buildReportCopy({ kind: 'monthly', monthKey: '2026-11', taken: 52, due: 60, measures: 4 })?.body).toBe(
      '52 de 60 doses e 4 medidas registradas. Relatório pronto para compartilhar com quem te acompanha.'
    )
  })
  it('M3: sem dose prevista ⇒ não envia', () => {
    expect(buildReportCopy({ kind: 'monthly', monthKey: '2026-11', taken: 0, due: 0, measures: 2 })).toBeNull()
  })
})

describe('regras de forma', () => {
  const longName = 'Cloridrato de Metformina de Liberação Prolongada'
  const all = [
    buildReportCopy({ kind: 'daily', missed: [{ medicineName: longName, scheduleTime: '08:00' }] }),
    buildReportCopy({ kind: 'weekly_timing', shift: { ...H1, medicineName: longName }, canPrefill: true }),
    buildReportCopy({ kind: 'weekly_gaps', gaps: { kind: 'medicine', medicineName: longName, missed: 3, due: 7, protocolId: null } }),
    buildReportCopy({ kind: 'weekly_gaps', gaps: { kind: 'shift', shift: 'afternoon', missed: 10, due: 14, protocolId: null } }),
    buildReportCopy({ kind: 'monthly', monthKey: '2026-09', taken: 120, due: 124, measures: 12 }),
  ]
  it.each(all.map((c, i) => [i, c]))('cenário %d: limites, sem emoji, sem "perdida", com assinatura "Revisar:" ou "Resumo de"', (_i, copy) => {
    expect(copy).not.toBeNull()
    expect(copy!.title).toMatch(/^(Revisar: |Resumo de )/)
    expect(copy!.title.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(copy!.body.length).toBeLessThanOrEqual(BODY_MAX)
    expect(`${copy!.title} ${copy!.body}`).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(`${copy!.title} ${copy!.body}`).not.toMatch(/perdid|esquec|parab|ótimo/i)
  })
})
