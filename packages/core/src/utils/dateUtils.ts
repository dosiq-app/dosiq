/* eslint-disable no-restricted-syntax */
/**
 * Date Utilities - Funções utilitárias para manipulação de datas
 *
 * IMPORTANTE: Todas as funções usam timezone local (GMT-3 para Brasil).
 * Nunca usar new Date('YYYY-MM-DD') diretamente, pois isso cria data em UTC.
 *
 * @module dateUtils
 */

/**
 * Converte string de data (YYYY-MM-DD) para Date em timezone local
 * Isso evita o problema de new Date('2024-01-01') criar data em UTC (meia-noite UTC)
 * que pode aparecer como dia anterior em GMT-3.
 *
 * @param {string} dateStr - Data no formato YYYY-MM-DD
 * @returns {Date} Date object em timezone local (meia-noite local)
 */
export function parseLocalDate(dateStr: string): Date {
  return new Date(dateStr + 'T00:00:00')
}

/**
 * Formata Date para string YYYY-MM-DD em timezone local
 * @param {Date} date - Date object
 * @returns {string} Data no formato YYYY-MM-DD
 */
export function formatLocalDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Verifica se um protocolo estava ativo em uma data específica.
 * Considera start_date e end_date do protocolo.
 *
 * @param {Object} protocol - Protocolo com start_date e end_date (strings YYYY-MM-DD)
 * @param {string|Date} date - Data a verificar (string YYYY-MM-DD ou Date object)
 * @returns {boolean} True se o protocolo estava ativo na data
 */
interface ProtocolDateRange {
  start_date?: string | null
  end_date?: string | null
}

export function isProtocolActiveOnDate(protocol: ProtocolDateRange, date: string | Date): boolean {
  // Converte para Date em timezone local
  const currentDate = typeof date === 'string' ? parseLocalDate(date) : date

  // Verificar se o protocolo já começou
  if (protocol.start_date) {
    const startDate = parseLocalDate(protocol.start_date)
    if (currentDate < startDate) return false
  }

  // Verificar se o protocolo já terminou
  // Nota: end_date é inclusivo, então comparamos com T23:59:59
  if (protocol.end_date) {
    const endDate = new Date(protocol.end_date + 'T23:59:59')
    if (currentDate > endDate) return false
  }

  return true
}

/**
 * Retorna a data de hoje formatada como YYYY-MM-DD no fuso informado.
 * @param {string} [tz='America/Sao_Paulo'] - Timezone IANA opcional (default São Paulo)
 * @returns {string} Data de hoje no formato YYYY-MM-DD
 */
export function getTodayLocal(tz: string): string {
  return formatLocalDate(getUserTime(new Date(), tz))
}

/**
 * Retorna a data de ontem formatada como YYYY-MM-DD no fuso informado.
 * @param {string} [tz='America/Sao_Paulo'] - Timezone IANA opcional (default São Paulo)
 * @returns {string} Data de ontem no formato YYYY-MM-DD
 */
export function getYesterdayLocal(tz: string): string {
  const yesterday = getUserTime(new Date(), tz)
  yesterday.setDate(yesterday.getDate() - 1)
  return formatLocalDate(yesterday)
}

/**
 * Adiciona dias a uma data e retorna em timezone local
 * @param {Date|string} date - Data base (Date object ou string YYYY-MM-DD)
 * @param {number} days - Número de dias a adicionar (pode ser negativo)
 * @returns {Date} Nova data em timezone local
 */
export function addDays(date: Date | string, days: number): Date {
  const baseDate = typeof date === 'string' ? parseLocalDate(date) : new Date(date)
  baseDate.setDate(baseDate.getDate() + days)
  return baseDate
}

/**
 * Segunda-feira 00:00 LOCAL da semana que contém `date` (semana começa na segunda).
 * Promovido do ScatterTrend (web + mobile) na 069 A1 — chave de semana do pedido de peso.
 * @param {Date} date - Instante de referência
 * @returns {Date} Nova Date na segunda-feira da semana, 00:00:00.000 local
 */
export function mondayOf(date: Date): Date {
  const monday = addDays(date, 0) // cópia da Date (evita new Date — R-020)
  monday.setHours(0, 0, 0, 0)
  const weekday = (monday.getDay() + 6) % 7 // 0 = segunda
  monday.setDate(monday.getDate() - weekday)
  return monday
}

/**
 * Calcula a diferença em dias entre duas datas
 * @param {Date|string} date1 - Primeira data
 * @param {Date|string} date2 - Segunda data
 * @returns {number} Diferença em dias (positivo se date2 > date1)
 */
export function daysDifference(date1: Date | string, date2: Date | string): number {
  const d1 = typeof date1 === 'string' ? parseLocalDate(date1) : date1
  const d2 = typeof date2 === 'string' ? parseLocalDate(date2) : date2
  // Diferença em horário de PAREDE (componentes locais lidos como UTC): um dia com troca de
  // horário de verão dura 23h/25h em ms reais e distorceria a contagem de dias.
  const diffTime = wallClockMs(d2) - wallClockMs(d1)
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24))
}

function wallClockMs(d: Date): number {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds())
}
/**
 * Retorna o nome do período/turno baseado no horário HH:mm
 * @param {string} timeStr - Horário no formato HH:mm
 * @returns {'Madrugada'|'Manhã'|'Tarde'|'Noite'}
 */
export function getPeriodFromTime(timeStr: string): 'Madrugada' | 'Manhã' | 'Tarde' | 'Noite' {
  if (!timeStr) return 'Manhã'
  const [h] = timeStr.split(':').map(Number)
  if (h >= 5 && h < 12) return 'Manhã'
  if (h >= 12 && h < 18) return 'Tarde'
  if (h >= 18 && h <= 23) return 'Noite'
  return 'Madrugada'
}

/**
 * Retorna a data/hora atual como objeto Date no fuso informado.
 * @param {string} [tz='America/Sao_Paulo'] - Timezone IANA opcional (default São Paulo)
 * @returns {Date}
 */
export function getNow(tz: string): Date {
  return getUserTime(new Date(), tz)
}

/**
 * Retorna a data/hora atual "bruta" (sem ajuste de fuso horário).
 * Útil para timers e momentos que serão processados por outras funções de fuso.
 * @returns {Date}
 */
export function getRawNow(): Date {
  return new Date()
}

/**
 * Retorna o timestamp atual em formato ISO (UTC)
 * @returns {string} ISO 8601 string
 */
export function getServerTimestamp(): string {
  return new Date().toISOString()
}

/** Instante (epoch ms) em ISO 8601 UTC — para filtro de `timestamptz`, nunca para dia local. */
export function instantToIso(epochMs: number): string {
  return new Date(epochMs).toISOString()
}

/**
 * Converte string ISO para objeto Date
 * @param {string} isoString 
 * @returns {Date}
 */
export function parseISO(isoString: string | number | Date): Date {
  return new Date(isoString)
}

/**
 * Variante nullable de parseISO — para call-sites com entrada opcional.
 * NUNCA afrouxar a assinatura de parseISO em si (R-283/D2 040-F6): `new Date(null)`
 * vira epoch 1970 (data clínica fantasma silenciosa) e `new Date(undefined)` vira
 * Invalid Date — ambos silenciosos se o compilador aceitasse null|undefined direto
 * no parseISO. Aqui o null é explícito no tipo de retorno, forçando o chamador a tratar.
 */
export function parseISOOrNull(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null
  return parseISO(value)
}

/**
 * Retorna o ISO UTC correspondente ao início do dia (00:00:00) no fuso informado.
 * @param {string} dateStr - Data no formato YYYY-MM-DD
 * @param {string} [tz='America/Sao_Paulo'] - Timezone IANA opcional (default São Paulo)
 * @returns {string} ISO 8601 string (UTC)
 */
export function getStartOfDayISO(dateStr: string, tz: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const wallMidnight = Date.UTC(y, m - 1, d)
  // Duas passadas: o offset de "meia-noite local" pode diferir do offset no palpite UTC.
  let instant = wallMidnight - tzOffsetMs(wallMidnight, tz)
  instant = wallMidnight - tzOffsetMs(instant, tz)
  // Meia-noite inexistente (DST que pula 00:00→01:00): o dia começa no instante da
  // virada, que é a meia-noite de parede pelo offset de antes da virada.
  if (localDayKey(instant, tz) < dateStr) {
    instant = wallMidnight - tzOffsetMs(instant, tz)
  }
  while (localDayKey(instant - 60 * 60 * 1000, tz) === dateStr) instant -= 60 * 60 * 1000
  return new Date(instant).toISOString()
}

/**
 * Offset do fuso (relógio de parede − UTC) em minutos no instante dado.
 * Cobre meia hora e 45 min (Kolkata, Kathmandu, Chatham) e o DST vigente naquele instante.
 * @param {Date} at - instante real
 * @param {string} tz - fuso IANA
 * @returns {number} minutos (ex.: −180 para São Paulo, +840 para Kiritimati)
 */
export function getTimezoneOffsetMinutes(at: Date, tz: string): number {
  return Math.round(tzOffsetMs(at.getTime(), tz) / 60000)
}

/** Offset do fuso (relógio de parede − UTC) em ms no instante dado; cobre meia hora e 45 min. */
function tzOffsetMs(epochMs: number, tz: string): number {
  const p = wallParts(epochMs, tz)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - (epochMs - (epochMs % 1000 + 1000) % 1000)
}

function wallParts(epochMs: number, tz: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(epochMs))
  const map: Record<string, number> = {}
  parts.forEach(p => { if (p.type !== 'literal') map[p.type] = Number(p.value) })
  return { year: map.year, month: map.month, day: map.day, hour: map.hour % 24, minute: map.minute, second: map.second }
}

function localDayKey(epochMs: number, tz: string): string {
  const p = wallParts(epochMs, tz)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/**
 * Retorna o ISO UTC correspondente ao fim do dia (23:59:59.999) no fuso informado.
 * @param {string} dateStr - Data no formato YYYY-MM-DD
 * @param {string} [tz='America/Sao_Paulo'] - Timezone IANA opcional (default São Paulo)
 * @returns {string} ISO 8601 string (UTC)
 */
export function getEndOfDayISO(dateStr: string, tz: string): string {
  // Dia local tem 23, 24 ou 25 h em DST: o fim é o início do dia seguinte − 1 ms.
  const [y, m, d] = dateStr.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
  return new Date(Date.parse(getStartOfDayISO(next, tz)) - 1).toISOString()
}

/**
 * Retorna um objeto Date "ajustado" para o fuso informado (default São Paulo)
 * para facilitar extração de horas/minutos locais em ambientes UTC.
 *
 * O Date retornado terá os mesmos valores de getHours(), getMinutes(), etc.
 * que um relógio no fuso informado mostraria naquele momento.
 *
 * @param {Date} [date] - Data base (default: agora)
 * @param {string} [tz='America/Sao_Paulo'] - Timezone IANA (ex: 'America/New_York')
 * @returns {Date}
 */
export function getUserTime(date: Date, tz: string): Date {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })

  const parts = formatter.formatToParts(date)
  const map: Record<string, string> = {}
  parts.forEach(p => { map[p.type] = p.value })

  // Construir string ISO simplificada para as partes do fuso
  // Ao criar o Date sem timezone, ele usa o timezone local da máquina (ex: UTC no CI)
  // mas preserva os números do fuso, garantindo que getHours() retorne o valor esperado.
  const isoStr = `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}`
  const result = new Date(isoStr)

  // Garantir preservação de milissegundos se disponíveis
  if (!isNaN(result.getTime())) {
    result.setMilliseconds(date.getMilliseconds())
  }

  return result
}

/**
 * Retorna um objeto Date "ajustado" para o fuso de São Paulo
 * para facilitar extração de horas/minutos locais em ambientes UTC.
 *
 * Wrapper retrocompatível de getUserTime (default 'America/Sao_Paulo').
 *
 * O Date retornado terá os mesmos valores de getHours(), getMinutes(), etc.
 * que um relógio em São Paulo mostraria naquele momento.
 *
 * @param {Date} [date] - Data base (default: agora)
 * @returns {Date}
 */
export function getSaoPauloTime(date: Date = new Date()): Date {
  return getUserTime(date, 'America/Sao_Paulo')
}

/**
 * Clona um objeto Date para evitar mutações.
 * @param {Date} date 
 * @returns {Date}
 */
export function cloneDate(date: Date): Date {
  return new Date(date.getTime())
}

/**
 * Adiciona meses a uma data e retorna um novo objeto Date.
 * @param {Date|string} date - Data base (Date object ou string YYYY-MM-DD)
 * @param {number} months - Número de meses a adicionar (pode ser negativo)
 * @returns {Date} Nova data
 */
export function addMonths(date: Date | string, months: number): Date {
  const baseDate = typeof date === 'string' ? parseLocalDate(date) : cloneDate(date)
  baseDate.setDate(1) // Seta dia 1 para evitar problemas com meses curtos
  baseDate.setMonth(baseDate.getMonth() + months)
  return baseDate
}

/**
 * Retorna o último dia de um determinado mês/ano.
 * @param {number} year 
 * @param {number} month - 0-11
 * @returns {number}
 */
export function getLastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
}

/**
 * Converte string datetime-local (YYYY-MM-DDTHH:mm) para objeto Date no fuso de SP.
 * @param {string} datetimeStr 
 * @returns {Date}
 */
export function parseLocalDatetime(datetimeStr: string): Date {
  if (!datetimeStr) return getRawNow()
  // Adiciona segundos e offset de Brasília se não houver
  const fullStr = datetimeStr.length === 16 ? `${datetimeStr}:00-03:00` : datetimeStr
  return new Date(fullStr)
}

/**
 * Converte timestamp numérico (ms) para objeto Date.
 * @param {number|string} timestamp 
 * @returns {Date}
 */
export function parseTimestamp(timestamp: number | string): Date {
  if (!timestamp) return getRawNow()
  return new Date(Number(timestamp))
}
