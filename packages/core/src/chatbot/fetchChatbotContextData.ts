/**
 * Leituras do contexto do assistente (CON-028, ADR-074, ADR-148).
 *
 * Fonte única dos selects: o servidor chama com o login de quem pergunta, e os apps instalados ainda
 * montam o texto no aparelho com a mesma função. Toda consulta filtra por `user_id`, mesmo com RLS.
 *
 * Cada bloco falha sozinho: leitura que erra ou passa do tempo entra em `unavailable`, e o texto diz
 * "indisponível". Lista vazia por erro faria o assistente afirmar que a pessoa não tem tratamento.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@dosiq/shared-data'
import { createDoseInstanceRepository } from '../repositories/createDoseInstanceRepository'
import { isProtocolVigentOn, type AdherenceProtocol } from '../utils/adherenceLogic'
import { deriveStockForecast, type StockForecastProtocol } from '../utils/stockForecast'
import { attachFullLadders } from '../utils/titrationLadder'
import { getRawNow, getTodayLocal, parseLocalDate, addDays, formatLocalDate, getStartOfDayISO } from '../utils/dateUtils'
import { getScheduleTimezone } from '../utils/timezoneUtils'
import { validateChatbotContextData, type ChatbotContextData } from './chatbotContextSchema'
import { MEASURE_TYPES } from './context/measures'
import type { ContextBlock, ContextMedicine, ContextProtocol, ContextStep } from './context/types'

/** Dias de doses lidos em volta de hoje: ontem à noite ainda pode estar na tolerância. */
const DOSE_WINDOW_DAYS = 2
const ADHERENCE_WINDOW_DAYS = 30
const READ_TIMEOUT_MS = 4000

const MEDICINE_FACTS = 'id, name, dosage_per_pill, dosage_unit, presentation, units_per_ml, concentration_volume_ml'
const MEDICINE_SELECT = `${MEDICINE_FACTS}, active_ingredient, therapeutic_class, stock(quantity)`
const PROTOCOL_SELECT = `id, medicine_id, name, frequency, interval_days, weekdays, time_schedule, dosage_per_intake,
  intake_unit, start_date, end_date, active, treatment_plan:treatment_plans(name),
  last_log:medicine_logs(medicine_id, taken_at, quantity_taken, injection_site, medicine:medicines(${MEDICINE_FACTS}))`
const LOG_SELECT = `protocol_id, medicine_id, dose_instance_id, taken_at, quantity_taken, medicine:medicines(${MEDICINE_FACTS})`
const STEP_SELECT = `titration_id, protocol_id, medicine_id, position, dose, intake_unit, duration_days, status, started_at,
  ended_at, medicine:medicines(${MEDICINE_FACTS})`
const MEASURE_SELECT = 'type, value, value_secondary, unit, context, measured_at'
/** Colunas de `user_settings` que o contexto usa. */
export const CHATBOT_SETTINGS_SELECT = 'display_name, birth_date, stock_tracking_enabled, timezone'

export interface ChatbotSettings {
  display_name?: string | null
  birth_date?: string | null
  stock_tracking_enabled?: boolean | null
  timezone?: string | null
}

type MedicineRow = ContextMedicine & { id: string }
type ProtocolRow = ContextProtocol

/**
 * Resumo de estoque do contexto do chatbot. 072 (ADR-126): a conta é da previsão canônica
 * `deriveStockForecast` — o mesmo número de dias e o mesmo "estoque baixo" do alerta e do `/estoque`.
 * Esta função só escolhe QUAIS medicamentos entram (os com tratamento vigente) e o saldo (lotes com
 * quantidade > 0). A escada fica
 * de fora (`steps: []`): as três superfícies de estoque respondem o mesmo número para a mesma entrada.
 *
 * O antigo eixo `min_stock_threshold` saiu: a coluna não existe no banco (42703 em prod,
 * 2026-11-12) — o ramo nunca rodou (RC3 E-3, AP-300).
 * @returns Array<{medicine,total,daysRemaining,isZero,isLow,dailyIntake}> (shape do CON-028)
 */
function summarizeStock(medicines: MedicineRow[] | null | undefined, protocols: ProtocolRow[] | null | undefined, today: string) {
  // 064: vigência, não só `active` — tratamento encerrado saía como consumo vivo na
  // resposta do chatbot ("quantos dias de X eu tenho").
  // Cast local: linhas cruas do Supabase (`medicine_id` pode ser `null`); a canônica compara
  // `p.medicine_id === medicineId`, que tolera null.
  const rows = (protocols || []) as unknown as StockForecastProtocol[]
  const activeMedicineIds = new Set(
    rows.filter((p) => isProtocolVigentOn(p as AdherenceProtocol, today)).map((p) => p.medicine_id)
  )
  return (medicines || [])
    .filter((m) => activeMedicineIds.has(m.id))
    .map((medicine) => {
      const total = (medicine.stock || []).filter((s) => s.quantity > 0).reduce((sum, s) => sum + s.quantity, 0)
      const forecast = deriveStockForecast({
        medicineId: medicine.id,
        medicine: medicine as AdherenceProtocol['medicine'],
        protocols: rows,
        quantity: total,
        steps: [],
        asOf: today,
      })
      return {
        medicine,
        total,
        daysRemaining: forecast.daysRemaining,
        isZero: forecast.isZero,
        isLow: forecast.isLow,
        dailyIntake: forecast.dailyIntake,
      }
    })
}

interface QueryResult {
  data?: unknown
  error?: { code?: string } | null
}

class ReadTimeout extends Error {
  code = 'timeout'
}

/** Falha ou demora viram `null`; o log leva só o nome da leitura e o código do erro. */
async function readOrNull<T>(name: string, run: () => PromiseLike<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ReadTimeout()), READ_TIMEOUT_MS)
    })
    const value = await Promise.race([run(), timeout])
    const error = (value as QueryResult | null)?.error
    if (error) throw error
    return value
  } catch (error) {
    console.error('[chatbot] leitura falhou:', name, (error as { code?: string } | null)?.code ?? 'sem_codigo')
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function readRows<T>(name: string, run: () => PromiseLike<QueryResult>): Promise<T[] | null> {
  const result = await readOrNull(name, run)
  return result && ((result.data ?? []) as T[])
}

/** Tomadas sobre tomadas mais perdidas (R-248); puladas não contam e nenhuma dose resolvida é nulo. */
async function readAdherence(repo: ReturnType<typeof createDoseInstanceRepository>, userId: string) {
  const now = getRawNow()
  const { taken, missed } = await repo.countByStatus({
    userId, fromTs: addDays(now, -ADHERENCE_WINDOW_DAYS), toTs: now, statuses: ['taken', 'missed'],
  })
  const total = taken + missed
  return { adherence: total > 0 ? Math.min(taken / total, 1) : null }
}

/** Duas últimas de cada tipo e o primeiro peso. Uma falha derruba o bloco: medida faltando pareceria medida inexistente. */
async function readMeasures(supabase: SupabaseClient<Database>, userId: string) {
  const query = (type: string, ascending: boolean, count: number) => () =>
    supabase.from('biomarkers_log').select(MEASURE_SELECT).eq('user_id', userId).eq('type', type)
      .order('measured_at', { ascending }).limit(count)
  const [firstWeight, ...latest] = await Promise.all([
    readRows('biomarkers_log.first', query('peso', true, 1)),
    ...MEASURE_TYPES.map((type) => readRows('biomarkers_log', query(type, false, 2))),
  ])
  if (!firstWeight || latest.some((rows) => !rows)) return null
  return { measures: latest.flatMap((rows) => rows ?? []), firstWeight: firstWeight[0] ?? null }
}

export interface FetchChatbotContextOptions {
  supabase: SupabaseClient<Database>
  getUserId: () => Promise<string>
  /** Fuso da agenda. Ausente ⇒ o de `user_settings`. */
  timezone?: string
  /** `user_settings` já lido por quem chama; evita repetir a consulta. */
  settings?: ChatbotSettings | null
}

export async function fetchChatbotContextData({
  supabase, getUserId, timezone: givenTimezone, settings: givenSettings,
}: FetchChatbotContextOptions): Promise<ChatbotContextData> {
  if (!supabase) throw new Error('fetchChatbotContextData: supabase é obrigatório')
  if (typeof getUserId !== 'function') throw new Error('fetchChatbotContextData: getUserId é obrigatório')
  const userId = await getUserId()
  if (!userId) throw new Error('fetchChatbotContextData: usuário não autenticado')

  const readSettings = async (): Promise<ChatbotSettings | null | undefined> => {
    if (givenSettings !== undefined) return givenSettings
    const result = await readOrNull('user_settings', () =>
      supabase.from('user_settings').select(CHATBOT_SETTINGS_SELECT).eq('user_id', userId).maybeSingle())
    return result ? (result.data as ChatbotSettings | null) : undefined
  }
  const settings = await readSettings()
  // Hora errada é pior que hora ausente: sem o fuso não há "hoje" confiável.
  if (settings === undefined && !givenTimezone) throw new Error('fetchChatbotContextData: fuso da agenda desconhecido')
  const timezone = givenTimezone ?? getScheduleTimezone(settings)

  const today = getTodayLocal(timezone)
  // Meia-noite do dia da agenda, nunca a do fuso da máquina.
  const startOfDay = (delta: number) => getStartOfDayISO(formatLocalDate(addDays(parseLocalDate(today), delta)), timezone)
  const doseRepo = createDoseInstanceRepository({ client: supabase })

  // Arquivado não sai para o modelo: o filtro mora aqui, na origem.
  const [medicines, protocols, logs, steps, doseInstances, measures, stats] = await Promise.all([
    readRows<MedicineRow>('medicines', () =>
      supabase.from('medicines').select(MEDICINE_SELECT).eq('user_id', userId).is('archived_at', null).gt('stock.quantity', 0)),
    readRows<ProtocolRow>('protocols', () =>
      supabase.from('protocols').select(PROTOCOL_SELECT).eq('user_id', userId).is('archived_at', null)
        .order('taken_at', { referencedTable: 'last_log', ascending: false })
        .limit(1, { referencedTable: 'last_log' })),
    readRows('medicine_logs', () =>
      supabase.from('medicine_logs').select(LOG_SELECT).eq('user_id', userId).gte('taken_at', startOfDay(0))),
    readRows<ContextStep>('titration_steps', () =>
      supabase.from('titration_steps').select(STEP_SELECT).eq('user_id', userId)),
    readOrNull('dose_instances', () => doseRepo.getWindow(userId, startOfDay(-DOSE_WINDOW_DAYS), startOfDay(DOSE_WINDOW_DAYS))),
    readMeasures(supabase, userId),
    readOrNull('dose_instances.adherence', () => readAdherence(doseRepo, userId)),
  ])

  const hasTreatments = Boolean(medicines && protocols)
  const failed: Record<ContextBlock, boolean> = {
    treatments: !hasTreatments,
    doses: !hasTreatments || !logs || !doseInstances,
    steps: !hasTreatments || !steps,
    stock: !hasTreatments,
    measures: !measures,
    adherence: !stats,
  }
  const ladders = attachFullLadders(protocols, steps)
  if (ladders.orphanTitrationIds.length) {
    console.error('[chatbot] escadas sem tratamento ligado:', ladders.orphanTitrationIds.length)
  }
  // Preferência ilegível conta como ligada: só o `false` explícito esconde o saldo.
  const stockTrackingEnabled = settings?.stock_tracking_enabled !== false
  const validation = validateChatbotContextData({
    medicines: medicines ?? [],
    protocols: ladders.protocols,
    logs: logs ?? [],
    stockSummary: stockTrackingEnabled && hasTreatments ? summarizeStock(medicines, protocols, today) : [],
    stats,
    doseInstances: doseInstances ?? [],
    measures: measures?.measures ?? [],
    firstWeight: measures?.firstWeight ?? null,
    profile: settings ? { display_name: settings.display_name, birth_date: settings.birth_date } : null,
    stockTrackingEnabled,
    timezone,
    unavailable: (Object.keys(failed) as ContextBlock[]).filter((block) => failed[block]),
  })
  if (validation.success === false) {
    const detail = validation.errors.map((e) => `${e.field}: ${e.message}`).join('; ')
    throw new Error(`fetchChatbotContextData: shape inválido (CON-028): ${detail}`)
  }
  return validation.data
}
