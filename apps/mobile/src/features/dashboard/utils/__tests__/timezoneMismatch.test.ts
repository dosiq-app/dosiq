import { timezoneCandidate, isTimezoneMismatchDismissed } from '../timezoneMismatch'
import { pickTodaySurfaces, tierOfCandidate, ALERT_HOME } from '../pickTodaySurfaces'

const AT = new Date('2026-07-15T15:00:00Z')
const base = {
  deviceTz: 'Europe/Lisbon',
  scheduleTz: 'America/Sao_Paulo',
  scheduleLoaded: true,
  hasScheduledTreatment: true,
  dismissedDeviceTz: null as string | null,
  at: AT,
}

describe('timezoneCandidate', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('offsets diferentes com tratamento com horário ⇒ candidato no degrau 4, casa do Perfil', () => {
    const c = timezoneCandidate(base)
    expect(c).toMatchObject({ kind: 'timezone', key: 'timezone:Europe/Lisbon', dismissed: false })
    expect(tierOfCandidate(c!)).toBe(4)
    expect(ALERT_HOME.timezone).toBe('profile_timezone')
  })

  it('mesmo offset com nome IANA diferente (Recife × Fortaleza) não dispara', () => {
    expect(timezoneCandidate({ ...base, deviceTz: 'America/Recife', scheduleTz: 'America/Fortaleza' })).toBeNull()
  })

  it('sem tratamento com horário não dispara', () => {
    expect(timezoneCandidate({ ...base, hasScheduledTreatment: false })).toBeNull()
  })

  it('antes de o fuso da agenda chegar do banco não dispara', () => {
    expect(timezoneCandidate({ ...base, scheduleLoaded: false })).toBeNull()
  })

  it('fuso inválido de qualquer lado não dispara', () => {
    expect(timezoneCandidate({ ...base, deviceTz: 'Foo/Bar' })).toBeNull()
    expect(timezoneCandidate({ ...base, scheduleTz: '' })).toBeNull()
  })

  it('dispensado com "Manter" no mesmo fuso do aparelho ⇒ dispensado', () => {
    expect(timezoneCandidate({ ...base, dismissedDeviceTz: 'Europe/Lisbon' })?.dismissed).toBe(true)
  })

  it('aparelho mudou de fuso depois da dispensa ⇒ volta', () => {
    expect(timezoneCandidate({ ...base, deviceTz: 'Europe/Paris', dismissedDeviceTz: 'Europe/Lisbon' })?.dismissed).toBe(false)
  })

  it('árbitro: dispensado não aparece e não segura o promo para sempre', () => {
    const c = timezoneCandidate({ ...base, dismissedDeviceTz: 'Europe/Lisbon' })!
    const s = pickTodaySurfaces({ hasHero: false, alerts: [c], stockUpsell: false, nudge: true })
    expect(s.alert).toBeNull()
    expect(s.promo).toBe('nudge')
  })

  it('árbitro: ativo vira o alerta e cala o promo (aviso técnico pendente)', () => {
    const s = pickTodaySurfaces({ hasHero: false, alerts: [timezoneCandidate(base)!], stockUpsell: false, nudge: true })
    expect(s.alert?.kind).toBe('timezone')
    expect(s.promo).toBeNull()
  })
})

describe('isTimezoneMismatchDismissed', () => {
  it('sem expiração por tempo: só a chave do fuso conta', () => {
    expect(isTimezoneMismatchDismissed('Europe/Lisbon', 'Europe/Lisbon')).toBe(true)
    expect(isTimezoneMismatchDismissed('Europe/Lisbon', null)).toBe(false)
    expect(isTimezoneMismatchDismissed('Europe/Paris', 'Europe/Lisbon')).toBe(false)
  })
})

describe('timezoneCandidate — volta para casa', () => {
  const at = new Date(2026, 11, 15, 12, 0)
  const base = { scheduleLoaded: true, hasScheduledTreatment: true, dismissedDeviceTz: null, at }
  it('aparelho no fuso de casa em modo viagem → returnHomeTz', () => {
    const c = timezoneCandidate({ ...base, deviceTz: 'America/Sao_Paulo', scheduleTz: 'Asia/Tokyo', homeTz: 'America/Sao_Paulo' })
    expect(c?.payload?.returnHomeTz).toBe('America/Sao_Paulo')
    expect(c?.key).toBe('timezone:return:America/Sao_Paulo')
  })
  it('terceiro fuso em modo viagem → card comum', () => {
    const c = timezoneCandidate({ ...base, deviceTz: 'Europe/Lisbon', scheduleTz: 'Asia/Tokyo', homeTz: 'America/Sao_Paulo' })
    expect(c?.payload?.returnHomeTz).toBeNull()
  })
  it('viagem ligada em Configurações com o aparelho em casa: sem card enquanto o aparelho não mudar', () => {
    const c = timezoneCandidate({ ...base, deviceTz: 'America/Sao_Paulo', scheduleTz: 'Europe/Lisbon', homeTz: 'America/Sao_Paulo', travelStartedOnTz: 'America/Sao_Paulo' })
    expect(c).toBeNull()
  })
  it('viagem ligada num fuso, aparelho volta para casa depois → card de volta', () => {
    const c = timezoneCandidate({ ...base, deviceTz: 'America/Sao_Paulo', scheduleTz: 'Europe/Lisbon', homeTz: 'America/Sao_Paulo', travelStartedOnTz: 'Europe/Lisbon' })
    expect(c?.payload?.returnHomeTz).toBe('America/Sao_Paulo')
  })
  it('sem modo viagem → card comum', () => {
    const c = timezoneCandidate({ ...base, deviceTz: 'America/Sao_Paulo', scheduleTz: 'Asia/Tokyo' })
    expect(c?.payload?.returnHomeTz).toBeNull()
  })
})
