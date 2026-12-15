const mockStore = new Map<string, string>()
jest.mock('@platform/storage/nativeStorageAdapter', () => ({
  nativeStorageAdapter: {
    getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => { mockStore.set(k, v) }),
    removeItem: jest.fn(async (k: string) => { mockStore.delete(k) }),
  },
}))

import { setScheduleTimezoneFromSettings, resetScheduleTimezone } from '../scheduleTimezone'
import {
  loadTravelMode, setTravelMode, resetTravelMode, getActiveTravelMode, parseTravelMode, travelModeKey,
  getDisplayTimezoneNow, displayTimezoneFor, __resetTravelModeForTests,
} from '../travelMode'

const TRIP = { homeTz: 'America/Sao_Paulo', travelTz: 'Asia/Tokyo' }

describe('travelMode', () => {
  beforeEach(() => {
    mockStore.clear()
    resetScheduleTimezone()
    __resetTravelModeForTests()
  })
  afterEach(() => {
    jest.clearAllMocks()
    jest.clearAllTimers()
  })

  it('em vigor com a agenda no fuso de casa: exibe no fuso da viagem, agenda intacta', () => {
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    setTravelMode('u1', TRIP)
    expect(getActiveTravelMode()).toEqual(TRIP)
    expect(getDisplayTimezoneNow()).toBe('Asia/Tokyo')
  })

  it('sem viagem, exibição = agenda', () => {
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    expect(getDisplayTimezoneNow()).toBe('America/Sao_Paulo')
    expect(displayTimezoneFor('America/Sao_Paulo')).toBe('America/Sao_Paulo')
  })

  it('displayTimezoneFor: só converte a agenda de casa da viagem', () => {
    setTravelMode('u1', TRIP)
    expect(displayTimezoneFor('America/Sao_Paulo')).toBe('Asia/Tokyo')
    expect(displayTimezoneFor('Europe/Lisbon')).toBe('Europe/Lisbon')
  })

  it('agenda trocada de verdade (mudança, outro aparelho) apaga a viagem (memória e aparelho)', async () => {
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    setTravelMode('u1', TRIP)
    setScheduleTimezoneFromSettings({ timezone: 'Asia/Tokyo' })
    expect(getActiveTravelMode()).toBeNull()
    await Promise.resolve()
    expect(mockStore.has(travelModeKey('u1'))).toBe(false)
    // voltar a agenda para casa depois não ressuscita a viagem antiga
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    expect(getActiveTravelMode()).toBeNull()
  })

  it('agenda ainda não carregada: nada em vigor', () => {
    setTravelMode('u1', TRIP)
    expect(getActiveTravelMode()).toBeNull()
  })

  it('carrega por usuário; outra conta não vê a viagem', async () => {
    mockStore.set(travelModeKey('u1'), JSON.stringify(TRIP))
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    await loadTravelMode('u2')
    expect(getActiveTravelMode()).toBeNull()
    await loadTravelMode('u1')
    expect(getActiveTravelMode()).toEqual(TRIP)
  })

  it('leitura do aparelho que termina depois de uma escolha nova não a sobrescreve', async () => {
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    mockStore.set(travelModeKey('u1'), JSON.stringify(TRIP))
    const loading = loadTravelMode('u1')
    setTravelMode('u1', null)
    await loading
    expect(getActiveTravelMode()).toBeNull()
  })

  it('viagem gravada para outra casa é apagada ao carregar (não reativa depois)', async () => {
    setScheduleTimezoneFromSettings({ timezone: 'Europe/Lisbon' })
    mockStore.set(travelModeKey('u1'), JSON.stringify(TRIP))
    await loadTravelMode('u1')
    await Promise.resolve()
    expect(mockStore.has(travelModeKey('u1'))).toBe(false)
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    expect(getActiveTravelMode()).toBeNull()
  })

  it('fim de sessão esquece em memória', () => {
    setScheduleTimezoneFromSettings({ timezone: 'America/Sao_Paulo' })
    setTravelMode('u1', TRIP)
    resetTravelMode()
    expect(getActiveTravelMode()).toBeNull()
  })

  it('guarda o fuso do aparelho na ativação; valor inválido é ignorado', () => {
    expect(parseTravelMode(JSON.stringify({ ...TRIP, startedOnTz: 'America/Sao_Paulo' }))).toEqual({ ...TRIP, startedOnTz: 'America/Sao_Paulo' })
    expect(parseTravelMode(JSON.stringify({ ...TRIP, startedOnTz: 'Mars/Base' }))).toEqual(TRIP)
  })

  it.each([
    [null], [''], ['{'], ['[]'], ['{"homeTz":"America/Sao_Paulo"}'],
    ['{"homeTz":"Mars/Base","travelTz":"Asia/Tokyo"}'],
    ['{"homeTz":"Asia/Tokyo","travelTz":"Asia/Tokyo"}'],
  ])('gravação inválida (%s) vira null', (raw) => {
    expect(parseTravelMode(raw as string | null)).toBeNull()
  })
})
