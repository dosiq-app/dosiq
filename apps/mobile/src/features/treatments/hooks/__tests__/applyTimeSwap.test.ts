import { applyTimeSwap } from '../useProtocolFormState'

describe('applyTimeSwap', () => {
  it('troca o horário agendado pelo proposto e reordena', () => {
    expect(applyTimeSwap(['08:00', '20:00'], { from: '20:00', to: '21:45' })).toEqual(['08:00', '21:45'])
    expect(applyTimeSwap(['08:00', '20:00'], { from: '08:00', to: '06:45' })).toEqual(['06:45', '20:00'])
  })

  it('horário de origem ausente ou proposto já na agenda ⇒ não mexe', () => {
    expect(applyTimeSwap(['08:00'], { from: '20:00', to: '21:45' })).toEqual(['08:00'])
    expect(applyTimeSwap(['08:00', '21:45'], { from: '08:00', to: '21:45' })).toEqual(['08:00', '21:45'])
  })

  it('sem troca ou troca malformada ⇒ agenda intacta', () => {
    expect(applyTimeSwap(['08:00'], null)).toEqual(['08:00'])
    expect(applyTimeSwap(['08:00'], { from: 8, to: '09:00' })).toEqual(['08:00'])
  })
})
