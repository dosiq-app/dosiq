// "Você já tomou/aplicou hoje?": materializa SÓ as ocorrências de hoje que a pessoa
// marcou e registra cada uma ancorada nela.
// Não toca `generated_through` (o planejador da janela é outro: ele avança a marca; aqui seria recuá-la).
//
// Estoque: `pre_stock` registra SEM consumir — o saldo foi lançado depois da dose e já vem sem ela.
// `consume` usa o caminho único de tomada (consome quando o controle de estoque está ligado).

import { createDoseInstanceRepository, type GeneratedInstance } from '@dosiq/core'
import { supabase } from '@platform/supabase/nativeSupabaseClient'
import { registerDose, registerPastDose } from '@dose/services/doseService'

export interface TakenTodayResult {
  registered: number
  failed: number
}

export type StockMode = 'pre_stock' | 'consume'

interface RegisterOptions {
  entryPoint: string
  stockMode: StockMode
}

type Repo = ReturnType<typeof createDoseInstanceRepository>

/** Chave por instante: o banco devolve `+00:00`, o gerador `.000Z` — mesmo instante, textos diferentes. */
const instantKey = (iso: string): string => String(Date.parse(iso))

/**
 * Linhas da tabela por instante; a ocorrência que já existia (cron, toque duplo) vem pela busca.
 * `created` = ids que ESTA chamada inseriu (as únicas que ela pode desfazer).
 */
async function instanceRows(repo: Repo, chosen: GeneratedInstance[]) {
  const inserted = (await repo.upsertMany(chosen as unknown as Record<string, unknown>[])) as any[]
  const byInstant = new Map<string, any>()
  for (const row of inserted) byInstant.set(instantKey(row.scheduled_for), row)
  const missing = chosen.filter((c) => !byInstant.has(instantKey(c.scheduled_for)))
  if (missing.length > 0) {
    try {
      const found = (await repo.findByProtocolAt(chosen[0].protocol_id, missing.map((m) => m.scheduled_for))) as any[]
      for (const row of found) byInstant.set(instantKey(row.scheduled_for), row)
    } catch (err) {
      await undoCreated(repo, inserted.map((r) => r.id).filter(Boolean))
      throw err
    }
  }
  return {
    rows: chosen.map((c) => byInstant.get(instantKey(c.scheduled_for)) ?? null),
    created: new Set<string>(inserted.map((r) => r.id).filter(Boolean)),
  }
}

async function registerOne(instance: GeneratedInstance, row: any, { entryPoint, stockMode }: RegisterOptions) {
  if (stockMode === 'pre_stock') return registerPastDose(row.id, { surface: 'mobile', entryPoint })
  return registerDose(
    {
      protocol_id: instance.protocol_id,
      medicine_id: row.medicine_id ?? instance.medicine_id,
      taken_at: instance.scheduled_for,
      quantity_taken: Number(row.expected_dose ?? instance.expected_dose),
    },
    { instanceId: row.id, surface: 'mobile', entryPoint },
  )
}

/** Ocorrência que esta chamada criou e não registrou volta a não existir — senão o cron a marca perdida. */
async function undoCreated(repo: Repo, ids: string[]) {
  if (ids.length === 0) return
  try {
    await repo.deletePendingByIds(ids)
  } catch {
    // best-effort: sem rede, a linha fica `pending` e a pessoa ainda pode registrar pela Hoje.
  }
}

/** Resultado de uma ocorrência: registrada, falhou, ou falhou numa linha que esta chamada criou. */
async function settleOne(instance: GeneratedInstance, row: any, options: RegisterOptions): Promise<'ok' | 'fail'> {
  if (!row?.id) return 'fail'
  // Ocorrência já resolvida: tomada conta como feita; perdida/pulada não vira tomada por aqui.
  if (row.status && row.status !== 'pending') return row.status === 'taken' ? 'ok' : 'fail'
  const result = await registerOne(instance, row, options)
  return result.success ? 'ok' : 'fail'
}

/**
 * `chosen` = ocorrências de hoje (gerador) que a pessoa marcou. Dose e remédio vêm da ocorrência
 * (snapshot do gerador — R-299), hora da tomada = horário da ocorrência (a pessoa disse "já tomei", não quando).
 */
export async function registerTakenToday(chosen: GeneratedInstance[], options: RegisterOptions): Promise<TakenTodayResult> {
  if (chosen.length === 0) return { registered: 0, failed: 0 }
  const repo = createDoseInstanceRepository({ client: supabase })
  const { rows, created } = await instanceRows(repo, chosen)
  const pendingCreated = new Set(created)
  let registered = 0
  try {
    for (let i = 0; i < chosen.length; i++) {
      if ((await settleOne(chosen[i], rows[i], options)) !== 'ok') continue
      registered++
      pendingCreated.delete(rows[i].id)
    }
  } finally {
    await undoCreated(repo, [...pendingCreated])
  }
  return { registered, failed: chosen.length - registered }
}
