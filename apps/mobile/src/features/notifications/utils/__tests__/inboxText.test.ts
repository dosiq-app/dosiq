import { resolveInboxTreatment, stripTelegramTitleLine, usesStoredTitle } from '../inboxText'

const ID = '57f8a12f-4e2b-4022-9bb6-e0f5b38c7f04'

describe('stripTelegramTitleLine', () => {
  it('tira a linha de título em negrito do relatório diário novo', () => {
    const body = '*Ontem ficou 1 dose sem registro*\n\nGlifage, 08:00\\. Toque para revisar\\.'
    expect(stripTelegramTitleLine('adherence_report', body)).toBe('Glifage, 08:00\\. Toque para revisar\\.')
  })

  it('vale para semanal, mensal e troca de etapa', () => {
    expect(stripTelegramTitleLine('weekly_adherence', '*T*\n\ncorpo')).toBe('corpo')
    expect(stripTelegramTitleLine('monthly_report', '*T*\n\ncorpo')).toBe('corpo')
    expect(stripTelegramTitleLine('titration_alert', '*Etapa 5 começa hoje*\n\nMounjaro')).toBe('Mounjaro')
  })

  it('não mexe no relatório antigo, que abre com saudação', () => {
    const legacy = 'Olá, *Paciente Exemplo*\\!\n\nSua adesão ontem foi de *0%*'
    expect(stripTelegramTitleLine('adherence_report', legacy)).toBe(legacy)
  })

  it('não mexe em outros tipos', () => {
    const body = '*Algo*\n\ntexto'
    expect(stripTelegramTitleLine('stock_alert', body)).toBe(body)
  })

  it('corpo nulo continua nulo', () => {
    expect(stripTelegramTitleLine('adherence_report', null)).toBeNull()
  })
})

describe('usesStoredTitle', () => {
  it('reconhece só os tipos com título do servidor', () => {
    expect(usesStoredTitle('adherence_report')).toBe(true)
    expect(usesStoredTitle('titration_alert')).toBe(true)
    expect(usesStoredTitle('dose_reminder')).toBe(false)
    expect(usesStoredTitle(undefined)).toBe(false)
  })
})

describe('resolveInboxTreatment', () => {
  it('usa a coluna protocol_id', () => {
    expect(resolveInboxTreatment({ protocol_id: ID })?.protocolId).toBe(ID)
  })

  it('cai para o metadado do envio', () => {
    expect(resolveInboxTreatment({ protocol_id: null, provider_metadata: { protocolId: ID } })?.protocolId).toBe(ID)
  })

  it('leva o horário proposto do insight semanal', () => {
    const r = resolveInboxTreatment({
      provider_metadata: { navigation: { params: { protocolId: ID, proposedTime: '21:45', scheduleTime: '20:00' } } },
    })
    expect(r).toEqual({ protocolId: ID, proposedTime: '21:45', scheduleTime: '20:00' })
  })

  it('sem id ⇒ null (abre a lista)', () => {
    expect(resolveInboxTreatment({ protocol_id: null, provider_metadata: {} })).toBeNull()
  })
})
