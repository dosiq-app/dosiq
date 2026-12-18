import { scheduleChanged } from '../scheduleChanged'

describe('scheduleChanged', () => {
  const base = { time_schedule: ['08:00', '20:00'], frequency: 'diário', interval_days: null, start_date: '2026-12-01', dosage_per_intake: 1 }

  it('sem anterior ou próximo ⇒ false', () => {
    expect(scheduleChanged(null, base)).toBe(false)
    expect(scheduleChanged(base, undefined)).toBe(false)
  })
  it('só a dose mudou ⇒ false', () => {
    expect(scheduleChanged(base, { ...base, dosage_per_intake: 2 })).toBe(false)
  })
  it('horários reordenados ⇒ false; horário novo ⇒ true', () => {
    expect(scheduleChanged(base, { ...base, time_schedule: ['20:00', '08:00'] })).toBe(false)
    expect(scheduleChanged(base, { ...base, time_schedule: ['09:00', '20:00'] })).toBe(true)
  })
  it('null ≡ vazio; frequência ou início mudou ⇒ true', () => {
    expect(scheduleChanged(base, { ...base, interval_days: '' })).toBe(false)
    expect(scheduleChanged(base, { ...base, frequency: 'semanal' })).toBe(true)
    expect(scheduleChanged(base, { ...base, start_date: '2026-12-16' })).toBe(true)
  })
  it('campo ausente no payload não conta como mudança', () => {
    expect(scheduleChanged(base, { dosage_per_intake: 1 })).toBe(false)
  })
})
