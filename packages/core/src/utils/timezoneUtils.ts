/**
 * Fusos IANA: validação, fuso da agenda, divergência aparelho × agenda e nome de cidade para a UI.
 *
 * Duas fontes de fuso convivem no app: a do aparelho (onde a pessoa está) e a da agenda
 * (`user_settings.timezone`, onde as doses moram). Estas funções não decidem qual usar —
 * quem chama escolhe a fonte; aqui só se valida, compara e rotula.
 */
import { DEFAULT_TIMEZONE, TIMEZONE_OPTIONS } from '../schemas/userSettingsSchema'
import { getTimezoneOffsetMinutes } from './dateUtils'

/** Teto de tamanho de um nome IANA (mesmo limite do trigger de `user_settings.timezone`). */
const MAX_TIMEZONE_LENGTH = 64

/**
 * O `Intl` deste motor aceita o fuso? Nunca lança (Hermes lança `RangeError` em fuso desconhecido).
 * @param {unknown} tz
 * @returns {boolean}
 */
export function isValidIanaTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false
  // Sem aparar: o valor aprovado aqui vai cru ao `Intl` das funções de data, que rejeita espaço.
  if (tz === '' || tz !== tz.trim() || tz.length > MAX_TIMEZONE_LENGTH) return false
  try {
    const resolved = new Intl.DateTimeFormat('en-GB', { timeZone: tz }).resolvedOptions().timeZone
    return typeof resolved === 'string' && resolved.length > 0
  } catch {
    return false
  }
}

/**
 * Fuso da agenda pronto para as funções de data: o gravado quando válido, senão São Paulo.
 * Settings ausente (ainda carregando), fuso nulo ou inválido nunca derrubam a tela.
 * @param {{ timezone?: string | null } | null | undefined} settings
 * @returns {string}
 */
export function getScheduleTimezone(settings: { timezone?: string | null } | null | undefined): string {
  const tz = settings?.timezone
  return isValidIanaTimezone(tz) ? tz : DEFAULT_TIMEZONE
}

/**
 * Aparelho e agenda mostram relógios diferentes no instante dado?
 * Compara o offset, não o nome: Recife × Fortaleza (mesmo offset) não divergem; SP × Lisboa sim.
 * Fuso ausente ou inválido de qualquer lado ⇒ `false` (a fonte cai para a agenda).
 * @param {string | null | undefined} deviceTz
 * @param {string | null | undefined} scheduleTz
 * @param {Date} at - instante real da comparação
 * @returns {boolean}
 */
export function timezonesDiverge(
  deviceTz: string | null | undefined,
  scheduleTz: string | null | undefined,
  at: Date,
): boolean {
  if (!isValidIanaTimezone(deviceTz) || !isValidIanaTimezone(scheduleTz)) return false
  if (deviceTz === scheduleTz) return false
  return getTimezoneOffsetMinutes(at, deviceTz) !== getTimezoneOffsetMinutes(at, scheduleTz)
}

/**
 * Nome curto da cidade de um fuso, para a UI. Nunca devolve o IANA cru.
 * Lista curada → primeiro trecho do rótulo ("Brasília", "Lisboa"); fora dela → último segmento
 * do IANA sem sublinhado ("Kiritimati", "Buenos Aires").
 * @param {string} tz
 * @returns {string}
 */
export function timezoneCityLabel(tz: string): string {
  if (!tz) return ''
  const option = TIMEZONE_OPTIONS.find((o) => o.value === tz)
  if (option) return option.label.split(',')[0].split('(')[0].trim()
  const last = tz.split('/').pop() ?? tz
  return last.replace(/_/g, ' ')
}

export interface TimezoneOption {
  value: string
  label: string
  offset: number
}

function gmtLabel(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+'
  const abs = Math.abs(offsetMinutes)
  const h = Math.floor(abs / 60)
  const m = abs % 60
  return `GMT${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`
}

/**
 * Opções do seletor de fuso: a lista curada e, quando o fuso gravado está fora dela, uma opção
 * extra no TOPO ("Cidade (GMT±h)", offset do instante `at`) para o seletor nunca ficar sem o
 * valor atual. Fuso inválido ou ausente → só a lista curada.
 */
export function timezoneOptionsWithCurrent(currentTz: string | null | undefined, at: Date): TimezoneOption[] {
  const base = TIMEZONE_OPTIONS as readonly TimezoneOption[]
  if (!isValidIanaTimezone(currentTz) || base.some((o) => o.value === currentTz)) return [...base]
  const minutes = getTimezoneOffsetMinutes(at, currentTz)
  return [
    { value: currentTz, label: `${timezoneCityLabel(currentTz)} (${gmtLabel(minutes)})`, offset: minutes / 60 },
    ...base,
  ]
}
