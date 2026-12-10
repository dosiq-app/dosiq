import { isReportKind, stripReportTitleLine } from '../reportInboxText'

describe('stripReportTitleLine', () => {
  it('tira a linha de título em negrito do relatório diário novo', () => {
    const body = '*Ontem ficou 1 dose sem registro*\n\nGlifage, 08:00\\. Toque para revisar\\.'
    expect(stripReportTitleLine('adherence_report', body)).toBe('Glifage, 08:00\\. Toque para revisar\\.')
  })

  it('vale para semanal e mensal', () => {
    expect(stripReportTitleLine('weekly_adherence', '*T*\n\ncorpo')).toBe('corpo')
    expect(stripReportTitleLine('monthly_report', '*T*\n\ncorpo')).toBe('corpo')
  })

  it('não mexe no relatório antigo, que abre com saudação', () => {
    const legacy = 'Olá, *Paciente Exemplo*\\!\n\nSua adesão ontem foi de *0%*'
    expect(stripReportTitleLine('adherence_report', legacy)).toBe(legacy)
  })

  it('não mexe em outros tipos', () => {
    const body = '*Etapa 5 começa hoje*\n\nMounjaro'
    expect(stripReportTitleLine('titration_alert', body)).toBe(body)
  })

  it('corpo nulo continua nulo', () => {
    expect(stripReportTitleLine('adherence_report', null)).toBeNull()
  })
})

describe('isReportKind', () => {
  it('reconhece só os relatórios', () => {
    expect(isReportKind('adherence_report')).toBe(true)
    expect(isReportKind('dose_reminder')).toBe(false)
    expect(isReportKind(undefined)).toBe(false)
  })
})
