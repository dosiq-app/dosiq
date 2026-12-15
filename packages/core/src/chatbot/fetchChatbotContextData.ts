// fetchChatbotContextData.js — Fetcher canônico do contexto do chatbot (CON-028, ADR-074).
//
// UMA definição dos selects, chamada pelas 3 superfícies (web/mobile client-side, Telegram
// server-side) → os inputs do builder convergem POR CONSTRUÇÃO, não por disciplina (FR-010
// mecanismo 1). Roda no runtime de cada superfície ("(A) client-build"): recebe o client
// Supabase + getUserId e devolve o shape cru/derivado que o builder consome.
//
// Estreito de propósito: é UMA leitura dedicada, NÃO a migração dos CRUD repos full
// (descopada por blast radius — RC3 F2). A saída é validada pelo seam Zod (CON-028) antes
// de chegar ao builder.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@dosiq/shared-data'
import { createDoseInstanceRepository } from '../repositories/createDoseInstanceRepository'
import { isProtocolVigentOn, type AdherenceProtocol } from '../utils/adherenceLogic'
import { deriveStockForecast, type StockForecastProtocol } from '../utils/stockForecast'
import { getRawNow, getTodayLocal, parseLocalDate, addDays, formatLocalDate, getStartOfDayISO } from '../utils/dateUtils'
import { validateChatbotContextData } from './chatbotContextSchema'

/** Janela (dias) de dose_instances ao redor de hoje p/ alimentar splitDayTimeline (carry-over+hoje+look-ahead). */
const DOSE_WINDOW_DAYS = 2
/** Janela de adesão instances-based (R-248). */
const ADHERENCE_WINDOW_DAYS = 30

/** Medicamento (linha crua do Supabase, `stock(*)` embedded). */
interface MedicineRow {
  id: string
  stock?: Array<{ quantity: number }> | null
  [key: string]: unknown
}

/** Protocolo (linha crua do Supabase). */
interface ProtocolRow {
  medicine_id: string | null
  active?: boolean | null
  [key: string]: unknown
}

/**
 * Resumo de estoque do contexto do chatbot. 072 (ADR-126): a conta é da previsão canônica
 * `deriveStockForecast` — o mesmo número de dias e o mesmo "estoque baixo" do alerta e do `/estoque`.
 * Esta função só escolhe QUAIS medicamentos entram (os com tratamento vigente) e o saldo (lotes com
 * quantidade > 0). Sem `titration_steps` no fetcher (D-3) ⇒ steps=[] (INV-4).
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

/**
 * Adesão leve instances-based (R-248): taken/(taken+missed) na janela; skipped_* neutro;
 * denom vazio → null. Substitui as duas implementações divergentes (web 30d-instances via
 * adherenceService vs Telegram 7d-logs) por uma fonte única no core.
 * @param repo - createDoseInstanceRepository
 * @param userId
 * @returns Promise<{adherence:number|null}>
 */
async function computeInstancesAdherence(repo: ReturnType<typeof createDoseInstanceRepository>, userId: string) {
  // Adesão é dado SECUNDÁRIO (1 linha no contexto): falha transitória na consulta NÃO deve
  // derrubar todo o contexto do chatbot. Degrada gracioso (null) — diferente dos selects
  // primários (medicines/protocols), que falham alto por design (FR-010).
  try {
    const now = getRawNow()
    const from = addDays(now, -ADHERENCE_WINDOW_DAYS)
    const { taken, missed } = await repo.countByStatus({ userId, fromTs: from, toTs: now })
    const denom = taken + missed
    return { adherence: denom > 0 ? Math.min(taken / denom, 1) : null }
  } catch (error) {
    console.error('[chatbot] Erro ao calcular adesão (degradando p/ null):', error?.message || error)
    return { adherence: null }
  }
}

/**
 * Busca + deriva o contexto do paciente para o chatbot (saída == entrada do builder, CON-028).
 * @param deps
 * @param deps.supabase - Cliente Supabase do runtime
 * @param deps.getUserId - () => Promise<string> (id do usuário autenticado)
 * @param deps.timezone - Fuso da agenda (IANA): define o "hoje" do contexto
 * @returns ChatbotContextData
 */
export async function fetchChatbotContextData({
  supabase,
  getUserId,
  timezone,
}: {
  supabase: SupabaseClient<Database>
  getUserId: () => Promise<string>
  timezone: string
}) {
  if (!supabase) throw new Error('fetchChatbotContextData: supabase é obrigatório')
  if (typeof getUserId !== 'function') throw new Error('fetchChatbotContextData: getUserId é obrigatório')

  const userId = await getUserId()
  if (!userId) throw new Error('fetchChatbotContextData: usuário não autenticado')

  const today = getTodayLocal(timezone)
  // Fronteiras = meia-noite do dia da AGENDA em `timezone`, não do fuso do runtime.
  const shiftedDay = (delta: number) => formatLocalDate(addDays(parseLocalDate(today), delta))
  const yesterdayIso = getStartOfDayISO(shiftedDay(-1), timezone)
  const windowFrom = getStartOfDayISO(shiftedDay(-DOSE_WINDOW_DAYS), timezone)
  const windowTo = getStartOfDayISO(shiftedDay(DOSE_WINDOW_DAYS), timezone)

  const doseRepo = createDoseInstanceRepository({ client: supabase })

  // Selects canônicos — uma definição, paralelos.
  const [medicinesRes, protocolsRes, logsRes, plansRes, profileRes, doseInstances, stats] = await Promise.all([
    // 094 FR-013: arquivado não sai para o LLM — o filtro na query é a única camada (o montador só
    // vê o que estas duas queries trazem).
    supabase.from('medicines').select('*, stock(*)').eq('user_id', userId).is('archived_at', null),
    supabase
      .from('protocols')
      .select('*, treatment_plan:treatment_plans(id, name, emoji, color)')
      .eq('user_id', userId)
      .is('archived_at', null),
    supabase.from('medicine_logs').select('protocol_id, taken_at').eq('user_id', userId).gte('taken_at', yesterdayIso),
    supabase.from('treatment_plans').select('id, name').eq('user_id', userId),
    // Perfil leve (nome/idade) p/ personalizar tom — DADO SECUNDÁRIO: degrada gracioso
    // (não derruba o contexto se falhar). Perfil vive em user_settings (1 linha/user).
    // 044 (CON-028 aditivo): `stock_tracking_enabled` no MESMO select do perfil — em modo
    // dose-only o bloco de estoque é OMITIDO do contexto (o payload nunca pode afirmar
    // "estoque 0"/"repor" para quem desligou o recurso).
    supabase
      .from('user_settings')
      .select('display_name, birth_date, stock_tracking_enabled')
      .eq('user_id', userId)
      .maybeSingle(),
    doseRepo.getWindow(userId, windowFrom, windowTo),
    computeInstancesAdherence(doseRepo, userId),
  ])

  // Falha alto: erro de select PRIMÁRIO não pode gerar contexto silenciosamente parcial (FR-010).
  for (const res of [medicinesRes, protocolsRes, logsRes, plansRes]) {
    if (res.error) throw res.error
  }

  const medicines = medicinesRes.data || []
  const protocols = protocolsRes.data || []
  // Fail-safe (AP-277): perfil ausente / erro no select secundário → estoque LIGADO (default do
  // DB, FR-009). Só o `false` explícito omite o bloco.
  const stockTrackingEnabled = profileRes.error ? true : profileRes.data?.stock_tracking_enabled !== false
  const data = {
    medicines,
    protocols,
    logs: logsRes.data || [],
    // Dose-only: array vazio → o builder não emite nenhuma linha de estoque.
    stockSummary: stockTrackingEnabled ? summarizeStock(medicines, protocols, today) : [],
    stats,
    doseInstances: doseInstances || [],
    treatmentPlans: plansRes.data || [],
    // Secundário: erro → null (não bloqueia o contexto).
    profile: profileRes.error ? null : profileRes.data || null,
    stockTrackingEnabled,
    timezone,
  }

  // Seam Zod (CON-028) — valida o shape antes do builder (FR-010 mecanismo 3).
  const validation = validateChatbotContextData(data)
  // `=== false` (não `!`): consumidores non-strict (mobile) só estreitam a união com literal
  if (validation.success === false) {
    const detail = validation.errors.map((e) => `${e.field}: ${e.message}`).join('; ')
    throw new Error(`fetchChatbotContextData: shape inválido (CON-028) — ${detail}`)
  }
  return validation.data
}
