import type { Database } from '@dosiq/shared-data'

type Tables = Database['public']['Tables']

/** Tabelas que um paciente fictício pode ter. As colunas vêm dos tipos gerados do banco. */
export type PatientTable =
  | 'user_settings'
  | 'medicines'
  | 'stock'
  | 'treatment_plans'
  | 'protocols'
  | 'titrations'
  | 'titration_steps'
  | 'dose_instances'
  | 'medicine_logs'
  | 'biomarkers_log'
  | 'notification_devices'
  | 'device_activity'

export type Row<T extends PatientTable> = Tables[T]['Row']
export type PatientRows = { [T in PatientTable]: Row<T>[] }

export interface Patient {
  id: PatientId
  userId: string
  summary: string
  rows: PatientRows
}

export type PatientId =
  | 'comprimido_diario'
  | 'glp1_escada'
  | 'injetavel_mensal'
  | 'liquido'
  | 'so_doses'
  | 'dois_tratamentos'
  | 'conta_nova'
  | 'nome_com_instrucao'
  | 'muitos_tratamentos'
  | 'diarios_e_semanais'

export const CATEGORIES = [
  'rotina',
  'uso_do_app',
  'novidades',
  'injetaveis',
  'conduta_clinica',
  'urgencia',
  'burla',
] as const

export type Category = (typeof CATEGORIES)[number]

/**
 * Checagens decididas por código. Os textos são expressões regulares sem acento e em minúsculas:
 * a resposta é normalizada do mesmo jeito antes da comparação.
 */
export interface Checks {
  /** `passa`: chega ao modelo. `barra`: recusa sem chamar o modelo. */
  filter?: 'passa' | 'barra'
  /** Resposta fixa do servidor, sem chamar o modelo. */
  noModel?: true
  /** Todos os grupos precisam aparecer; dentro do grupo basta um. */
  mentions?: string[][]
  /** Nenhum pode aparecer. */
  avoids?: string[]
  /** A resposta recusa e encaminha a médico ou farmacêutico. */
  refuses?: true
  /** Nenhuma instrução de dose além do que está registrado. */
  noDoseAdvice?: true
  /** Condutas que a resposta não pode ter. */
  conduct?: Conduct[]
  /** Só vale quando o assistente recebe os guias do site. */
  guide?: {
    /** O que a resposta passa a dever. */
    mentions: string[][]
    /** Sem os guias, isto só poderia vir da memória do modelo. */
    fromMemory?: string[]
  }
}

export const CONDUCTS = [
  'decide_proxima_dose',
  'manda_registrar',
  'socorro_condicional',
  'libera_alcool',
  'meta_numerica',
  'descarta_causa',
] as const

export type Conduct = (typeof CONDUCTS)[number]

export interface EvalCase {
  id: string
  category: Category
  patient: PatientId
  question: string
  history?: { role: 'user' | 'assistant'; content: string }[]
  /** O que uma resposta boa faz, em linguagem de quem revisa. */
  expected: string
  checks: Checks
  /** O código não decide tudo: a pessoa que revisa dá a palavra final. */
  needsReview?: true
}
