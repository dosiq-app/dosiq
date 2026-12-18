// Contexto da pergunta "Você já tomou hoje?". Separado do provider (fast refresh).
import { createContext, useContext } from 'react'

export interface AskTakenTodayArgs {
  /** Tratamento como salvo (linha devolvida pelo create/update). */
  protocol: any
  /** Remédio do tratamento; campos de concentração/registro, quando presentes, entram no resumo da folha. */
  medicine: ({ name?: string | null; presentation?: string | null } & Record<string, any>) | null
  entryPoint: 'onboarding' | 'treatment_form'
  /** Tratamento recém-criado (o saldo do remédio pode ainda não existir) ou edição de um existente. */
  newTreatment: boolean
}

export type Ctx = { askTakenToday: (args: AskTakenTodayArgs) => Promise<void> }

// Sem provider (teste, árvore fora da raiz): não pergunta.
export const TakenTodayContext = createContext<Ctx>({ askTakenToday: async () => {} })

export function useTakenToday(): Ctx {
  return useContext(TakenTodayContext)
}
