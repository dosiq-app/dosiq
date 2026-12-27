import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { describe, it, expect, afterAll, afterEach, beforeAll, vi } from 'vitest'
import { startFakeSupabase, type FakeSupabase } from '../../../../../scripts/evals/chatbot/fakeSupabase'
import { EVAL_NOW, PATIENTS } from '../../../../../scripts/evals/chatbot/patients'
import { buildPatientContext, MAX_CONTEXT_CHARS } from '../buildPatientContext'
import { fetchChatbotContextData } from '../fetchChatbotContextData'

/**
 * Textos aprovados pelo PO, um por paciente fictício. Passa pelo cliente e pelos selects reais: um
 * campo fora do select ou uma frase mudada quebra aqui. Mudar um texto exige nova aprovação e nova
 * medição do assistente.
 */

let server: FakeSupabase
const reads: string[] = []

beforeAll(async () => {
  const patients = Object.values(PATIENTS)
  server = await startFakeSupabase((userId) => patients.find((p) => p.userId === userId))
})
afterAll(() => server.close())
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  vi.clearAllTimers()
  reads.length = 0
})

async function contextOf(userId: string): Promise<string> {
  vi.useFakeTimers({ now: new Date(EVAL_NOW), toFake: ['Date'] })
  const supabase = createClient(server.url, 'ficticia', {
    auth: { persistSession: false },
    global: {
      fetch: (input, init) => {
        reads.push(new URL(String(input)).pathname)
        return fetch(input, init)
      },
    },
  })
  return buildPatientContext(await fetchChatbotContextData({ supabase: supabase as never, getUserId: async () => userId }))
}

describe('contexto aprovado', () => {
  it.each(Object.values(PATIENTS))('$id sai igual ao texto aprovado', async ({ id, userId }) => {
    const text = await contextOf(userId)
    const approved = readFileSync(path.join(import.meta.dirname, 'approved', `${id}.txt`), 'utf8').trimEnd()
    expect(server.errors).toEqual([])
    expect(text).toBe(approved)
    expect(text.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS)
  })

  it('não leva id, e-mail nem telefone', async () => {
    const text = await contextOf(PATIENTS.muitos_tratamentos.userId)
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
    expect(text).not.toContain('@')
  })

  it('faz 13 leituras: com o login, 14 por mensagem', async () => {
    await contextOf(PATIENTS.glp1_escada.userId)
    expect(reads).toHaveLength(13)
  })
})
