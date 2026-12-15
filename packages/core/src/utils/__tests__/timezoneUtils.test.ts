import { describe, it, expect } from 'vitest'
import {
  isValidIanaTimezone,
  getScheduleTimezone,
  timezonesDiverge,
  timezoneCityLabel,
  timezoneOptionsWithCurrent,
} from '../timezoneUtils'
import { TIMEZONE_OPTIONS } from '../../schemas/userSettingsSchema'

describe('isValidIanaTimezone', () => {
  it('aceita IANA válido dentro e fora da lista curada', () => {
    expect(isValidIanaTimezone('America/Sao_Paulo')).toBe(true)
    expect(isValidIanaTimezone('Pacific/Kiritimati')).toBe(true)
    expect(isValidIanaTimezone('Asia/Kathmandu')).toBe(true)
  })

  it('rejeita fuso com espaço nas pontas (o valor aprovado vai cru ao Intl)', () => {
    expect(isValidIanaTimezone(' America/Sao_Paulo')).toBe(false)
    expect(isValidIanaTimezone('Europe/Lisbon ')).toBe(false)
    expect(getScheduleTimezone({ timezone: ' Europe/Lisbon ' })).toBe('America/Sao_Paulo')
  })

  it('rejeita vazio, nulo, não-string, inventado e longo demais', () => {
    expect(isValidIanaTimezone('')).toBe(false)
    expect(isValidIanaTimezone('   ')).toBe(false)
    expect(isValidIanaTimezone(null)).toBe(false)
    expect(isValidIanaTimezone(undefined)).toBe(false)
    expect(isValidIanaTimezone(42)).toBe(false)
    expect(isValidIanaTimezone('Foo/Bar')).toBe(false)
    expect(isValidIanaTimezone(`America/${'x'.repeat(70)}`)).toBe(false)
  })
})

describe('getScheduleTimezone', () => {
  it('usa o fuso gravado quando válido', () => {
    expect(getScheduleTimezone({ timezone: 'Pacific/Kiritimati' })).toBe('Pacific/Kiritimati')
  })

  it('cai para São Paulo com settings ausente, fuso nulo, vazio ou inválido', () => {
    expect(getScheduleTimezone(null)).toBe('America/Sao_Paulo')
    expect(getScheduleTimezone(undefined)).toBe('America/Sao_Paulo')
    expect(getScheduleTimezone({ timezone: null })).toBe('America/Sao_Paulo')
    expect(getScheduleTimezone({ timezone: '' })).toBe('America/Sao_Paulo')
    expect(getScheduleTimezone({ timezone: 'Foo/Bar' })).toBe('America/Sao_Paulo')
  })
})

describe('timezonesDiverge', () => {
  const winter = new Date('2026-07-01T12:00:00Z')

  it('mesmo offset com nomes diferentes não diverge', () => {
    expect(timezonesDiverge('America/Recife', 'America/Fortaleza', winter)).toBe(false)
    expect(timezonesDiverge('America/Sao_Paulo', 'America/Sao_Paulo', winter)).toBe(false)
  })

  it('offsets diferentes no instante divergem', () => {
    expect(timezonesDiverge('Europe/Lisbon', 'America/Sao_Paulo', winter)).toBe(true)
    expect(timezonesDiverge('Pacific/Kiritimati', 'America/Sao_Paulo', winter)).toBe(true)
  })

  it('compara no instante: Lisboa × Londres nunca, SP × Lisboa em qualquer época', () => {
    const january = new Date('2026-01-15T12:00:00Z')
    expect(timezonesDiverge('Europe/Lisbon', 'Europe/London', january)).toBe(false)
    expect(timezonesDiverge('Europe/Lisbon', 'Europe/London', winter)).toBe(false)
    expect(timezonesDiverge('Europe/Lisbon', 'America/Sao_Paulo', january)).toBe(true)
  })

  it('fuso ausente ou inválido não diverge (fonte cai para a agenda)', () => {
    expect(timezonesDiverge(null, 'America/Sao_Paulo', winter)).toBe(false)
    expect(timezonesDiverge('Foo/Bar', 'America/Sao_Paulo', winter)).toBe(false)
    expect(timezonesDiverge('Europe/Lisbon', '', winter)).toBe(false)
  })
})

describe('timezoneCityLabel', () => {
  it('usa o nome curado da lista quando existe', () => {
    expect(timezoneCityLabel('America/Sao_Paulo')).toBe('Brasília')
    expect(timezoneCityLabel('Europe/Lisbon')).toBe('Lisboa')
  })

  it('fora da lista usa o último segmento do IANA, sem sublinhado', () => {
    expect(timezoneCityLabel('Pacific/Kiritimati')).toBe('Kiritimati')
    expect(timezoneCityLabel('America/Argentina/Buenos_Aires')).toBe('Buenos Aires')
  })

  it('nunca devolve vazio nem IANA cru', () => {
    expect(timezoneCityLabel('')).toBe('')
    expect(timezoneCityLabel('UTC')).toBe('UTC')
    expect(timezoneCityLabel('Pacific/Kiritimati')).not.toContain('/')
  })
})

describe('timezoneOptionsWithCurrent (DR7)', () => {
  const AT = new Date('2026-07-01T12:00:00Z')

  it('fuso da lista: devolve a lista curada sem duplicar', () => {
    const opts = timezoneOptionsWithCurrent('America/Sao_Paulo', AT)
    expect(opts).toHaveLength(TIMEZONE_OPTIONS.length)
    expect(opts.filter((o) => o.value === 'America/Sao_Paulo')).toHaveLength(1)
  })

  it('fuso fora da lista: entra no topo com cidade e GMT do instante', () => {
    const opts = timezoneOptionsWithCurrent('Asia/Tokyo', AT)
    expect(opts[0]).toEqual({ value: 'Asia/Tokyo', label: 'Tokyo (GMT+9)', offset: 9 })
    expect(opts).toHaveLength(TIMEZONE_OPTIONS.length + 1)
  })

  it('meia hora e horário de verão no rótulo', () => {
    expect(timezoneOptionsWithCurrent('Asia/Kolkata', AT)[0].label).toBe('Kolkata (GMT+5:30)')
    expect(timezoneOptionsWithCurrent('Europe/Paris', AT)[0].label).toBe('Paris (GMT+2)')
  })

  it('fuso inválido ou vazio: só a lista curada', () => {
    expect(timezoneOptionsWithCurrent('Foo/Bar', AT)).toHaveLength(TIMEZONE_OPTIONS.length)
    expect(timezoneOptionsWithCurrent(null, AT)).toHaveLength(TIMEZONE_OPTIONS.length)
  })
})
