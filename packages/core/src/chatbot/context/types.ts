/** Formas mínimas que os blocos do contexto leem. Cada campo está no select do fetcher. */

export interface ContextMedicine {
  id?: string
  name?: string | null
  active_ingredient?: string | null
  therapeutic_class?: string | null
  dosage_per_pill?: number | null
  dosage_unit?: string | null
  presentation?: string | null
  units_per_ml?: number | null
  concentration_volume_ml?: number | null
  stock?: Array<{ quantity: number }> | null
  archived_at?: string | null
}

export interface ContextLog {
  protocol_id?: string | null
  medicine_id?: string | null
  dose_instance_id?: string | null
  taken_at: string
  quantity_taken?: number | null
  injection_site?: string | null
  medicine?: ContextMedicine | null
}

export interface ContextStep {
  titration_id: string
  protocol_id?: string | null
  medicine_id?: string | null
  position: number
  dose: number | string
  intake_unit?: string | null
  duration_days?: number | null
  status: string
  started_at?: string | null
  ended_at?: string | null
  medicine?: ContextMedicine | null
  [key: string]: unknown
}

export interface ContextProtocol {
  id: string
  medicine_id: string | null
  name?: string | null
  frequency?: string | null
  interval_days?: number | null
  weekdays?: string[] | null
  time_schedule?: string[] | null
  dosage_per_intake?: number | null
  intake_unit?: string | null
  start_date?: string | null
  end_date?: string | null
  active?: boolean | null
  treatment_plan?: { name?: string | null } | null
  /** Só o registro mais recente do tratamento. */
  last_log?: ContextLog[] | null
  /** Escada completa, ligada por `attachFullLadders`. */
  titration_steps?: ContextStep[] | null
  [key: string]: unknown
}

export interface ContextInstance {
  id?: string
  protocol_id?: string | null
  medicine_id?: string | null
  scheduled_for: string
  expected_dose?: number | null
  status: string
  tolerance_minutes?: number | null
  medicine?: ContextMedicine | null
}

export interface ContextMeasure {
  type: string
  value: number
  value_secondary?: number | null
  unit: string
  context?: string | null
  measured_at: string
}

export interface ContextStock {
  medicine?: ContextMedicine | null
  total?: number | null
  daysRemaining?: number | null
  dailyIntake?: number | null
  isZero?: boolean | null
  isLow?: boolean | null
}

export interface ContextProfile {
  display_name?: string | null
  birth_date?: string | null
}

/** Blocos cuja leitura falhou. O texto diz "indisponível"; nunca mostra lista vazia como se fosse fato. */
export type ContextBlock = 'treatments' | 'doses' | 'steps' | 'measures' | 'adherence' | 'stock'

/** Entrada do montador: a saída do fetcher (CON-028). */
export interface PatientContextInput {
  timezone: string
  profile?: ContextProfile | null
  medicines?: ContextMedicine[]
  protocols?: ContextProtocol[]
  /** Registros desde o início do dia da agenda. */
  logs?: ContextLog[]
  /** Ocorrências de ontem e de hoje. */
  doseInstances?: ContextInstance[]
  /** Duas últimas medidas de cada tipo, da mais nova para a mais antiga. */
  measures?: ContextMeasure[]
  firstWeight?: ContextMeasure | null
  stats?: { adherence?: number | null } | null
  stockSummary?: ContextStock[]
  stockTrackingEnabled?: boolean
  unavailable?: ContextBlock[]
}

/** Instante real e o mesmo momento no relógio da agenda, calculados uma vez por contexto. */
export interface ContextClock {
  now: Date
  /** Relógio da agenda: serve para ler hora e dia, nunca como instante. */
  wall: Date
  today: string
  timezone: string
}

export const UNAVAILABLE = 'dado indisponível agora'
