/**
 * Forma do contexto do assistente (CON-028): saída do fetcher e entrada do montador.
 *
 * Confere presença e tipo do que o texto usa; coluna a mais passa. Bloco que não pôde ser lido vem em
 * `unavailable`, porque os padrões abaixo transformariam a falha em lista vazia.
 */
import { z } from 'zod'
import type { ContextMedicine, ContextProtocol, PatientContextInput } from './context/types'

const text = z.string().nullable().optional()
const number = z.number().nullable().optional()

const medicineSchema = z
  .object({
    id: z.string().optional(),
    name: text,
    active_ingredient: text,
    therapeutic_class: text,
    dosage_per_pill: number,
    dosage_unit: text,
    presentation: text,
    units_per_ml: number,
    concentration_volume_ml: number,
  })
  .passthrough() as unknown as z.ZodType<ContextMedicine>

const logSchema = z
  .object({
    protocol_id: text,
    medicine_id: text,
    dose_instance_id: text,
    taken_at: z.string(),
    quantity_taken: number,
    injection_site: text,
    medicine: medicineSchema.nullable().optional(),
  })
  .passthrough()

const protocolSchema = z
  .object({ id: z.string(), medicine_id: z.string().nullable(), last_log: z.array(logSchema).nullable().optional() })
  .passthrough() as unknown as z.ZodType<ContextProtocol>

const instanceSchema = z
  .object({
    id: z.string().optional(),
    protocol_id: text,
    medicine_id: text,
    scheduled_for: z.string(),
    expected_dose: number,
    status: z.string(),
    tolerance_minutes: number,
    medicine: medicineSchema.nullable().optional(),
  })
  .passthrough()

const measureSchema = z
  .object({
    type: z.string(),
    value: z.number(),
    value_secondary: number,
    unit: z.string(),
    context: text,
    measured_at: z.string(),
  })
  .passthrough()

const stockSummaryEntrySchema = z
  .object({
    medicine: medicineSchema.nullable().optional(),
    total: number,
    daysRemaining: number,
    dailyIntake: number,
    isZero: z.boolean().nullable().optional(),
    isLow: z.boolean().nullable().optional(),
  })
  .passthrough()

export const chatbotContextDataSchema = z.object({
  medicines: z.array(medicineSchema).default([]),
  protocols: z.array(protocolSchema).default([]),
  /** Registros desde o início do dia da agenda. */
  logs: z.array(logSchema).default([]),
  stockSummary: z.array(stockSummaryEntrySchema).default([]),
  /** `adherence` de 0 a 1; nulo quando nenhuma dose foi resolvida. */
  stats: z.object({ adherence: z.number().min(0).max(1).nullable().optional() }).passthrough().nullable().default(null),
  doseInstances: z.array(instanceSchema).default([]),
  measures: z.array(measureSchema).default([]),
  firstWeight: measureSchema.nullable().default(null),
  profile: z.object({ display_name: text, birth_date: text }).passthrough().nullable().default(null),
  stockTrackingEnabled: z.boolean().default(true),
  /** Fuso da agenda (IANA): define o "hoje" e os horários do texto. */
  timezone: z.string().min(1),
  unavailable: z.array(z.enum(['treatments', 'doses', 'steps', 'measures', 'adherence', 'stock'])).default([]),
}) satisfies z.ZodType<PatientContextInput, unknown>

export type ChatbotContextData = z.infer<typeof chatbotContextDataSchema>

export type ValidateChatbotContextDataResult =
  | { success: true; data: ChatbotContextData }
  | { success: false; errors: Array<{ field: string; message: string }> }

export function validateChatbotContextData(data: unknown): ValidateChatbotContextDataResult {
  const result = chatbotContextDataSchema.safeParse(data)
  if (!result.success) {
    return {
      success: false,
      errors: result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    }
  }
  return { success: true, data: result.data }
}
