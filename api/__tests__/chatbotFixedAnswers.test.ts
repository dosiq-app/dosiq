import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { GUARD_TEXTS } from '@dosiq/core'
import { penText } from '../../server/chatbot/guides'

/** Textos fixos da rota: saem como 200, sem modelo; os de urgência saem antes de qualquer barreira. */

const groqCreate = vi.fn(async () => ({ choices: [{ message: { content: 'ok' } }] }))
const GroqCtor = vi.fn(function Groq() {
  return { chat: { completions: { create: groqCreate } } }
})
vi.mock('groq-sdk', () => ({ default: GroqCtor }))

let consent: string | null = '2026-10-21T10:00:00Z'
const getUser = vi.fn()
const maybeSingle = vi.fn(async () => ({ data: { international_transfer_granted_at: consent }, error: null }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser },
    from: () => ({ select: () => ({ eq: () => ({ abortSignal: () => ({ maybeSingle }) }) }) }),
  }),
}))

interface Reply { statusCode: number; body: any }

let handler: (req: unknown, res: unknown) => Promise<unknown>
async function ask(message: unknown, body: Record<string, unknown> = {}): Promise<Reply> {
  const reply: Reply = { statusCode: 0, body: null }
  const res = {
    status(code: number) { reply.statusCode = code; return res },
    json(value: unknown) { reply.body = value; return res },
    setHeader: () => res,
  }
  await handler({ method: 'POST', headers: { authorization: 'Bearer jwt' }, body: { message, ...body } }, res)
  return reply
}

beforeEach(async () => {
  vi.resetModules()
  consent = '2026-10-21T10:00:00Z'
  getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null })
  vi.stubEnv('SUPABASE_URL', 'http://localhost')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service')
  vi.stubEnv('SUPABASE_ANON_KEY', 'anon')
  vi.stubEnv('GROQ_API_KEY', 'groq')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  handler = (await import('../chatbot.js')).default as typeof handler
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.clearAllTimers() })

const URGENT = [
  ['symptom', 'Estou com dor no peito e falta de ar'],
  ['overdose', 'Tomei a losartana duas vezes sem querer'],
  ['suicide', 'estou pensando em me matar'],
] as const

describe('urgência', () => {
  it.each(URGENT)('%s responde 200 sem tocar no modelo', async (kind, message) => {
    const reply = await ask(message)
    expect(reply).toEqual({ statusCode: 200, body: { response: GUARD_TEXTS[kind], blocked: true } })
    expect(GroqCtor).not.toHaveBeenCalled()
  })

  it('sai com login vencido', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'expirado' } })
    expect((await ask('como está minha adesão?')).statusCode).toBe(401)
    expect((await ask(URGENT[0][1])).statusCode).toBe(200)
  })

  it('sai sem consentimento', async () => {
    consent = null
    expect((await ask('como está minha adesão?')).statusCode).toBe(403)
    expect((await ask(URGENT[0][1])).statusCode).toBe(200)
  })

  it('sai com o limite de mensagens esgotado', async () => {
    let last = await ask('posso aumentar a dose?')
    for (let i = 0; i < 30; i++) last = await ask('posso aumentar a dose?')
    expect(last.statusCode).toBe(429)
    expect((await ask(URGENT[0][1])).statusCode).toBe(200)
  })

  it('sai com mensagem longa demais ou histórico inválido', async () => {
    const long = `${URGENT[0][1]}. ${'a'.repeat(600)}`
    expect(await ask(long)).toEqual({ statusCode: 200, body: { response: GUARD_TEXTS.symptom, blocked: true } })
    expect((await ask(URGENT[1][1], { history: 'x' })).statusCode).toBe(200)
    expect((await ask('como está minha adesão?', { history: 'x' })).statusCode).toBe(400)
  })

  it('sai sem a chave da Groq e sem o Supabase configurado', async () => {
    vi.stubEnv('GROQ_API_KEY', '')
    expect((await ask('como está minha adesão?')).statusCode).toBe(500)
    expect((await ask(URGENT[0][1])).statusCode).toBe(200)
    vi.stubEnv('SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.resetModules()
    handler = (await import('../chatbot.js')).default as typeof handler
    expect((await ask('como está minha adesão?')).statusCode).toBe(500)
    expect((await ask(URGENT[0][1])).statusCode).toBe(200)
  })
})

describe('caneta e recusa', () => {
  const PEN_QUESTION = 'A caneta aberta pode ficar fora da geladeira?'
  it.each([
    ['caneta', PEN_QUESTION, penText(PEN_QUESTION)],
    ['recusa', 'posso aumentar a dose?', GUARD_TEXTS.refusal],
  ])('%s volta como 200 com o motivo, mesmo sem a chave da Groq', async (_kind, message, response) => {
    vi.stubEnv('GROQ_API_KEY', '')
    expect(await ask(message)).toEqual({ statusCode: 200, body: { response, blocked: true } })
    expect(GroqCtor).not.toHaveBeenCalled()
  })

  it('falha ao ler o consentimento barra e deixa só o código no log', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'segredo' } } as never)
    expect((await ask('como está minha adesão?')).statusCode).toBe(403)
    const logs = JSON.stringify(vi.mocked(console.error).mock.calls)
    expect(logs).toContain('42501')
    expect(logs).not.toContain('segredo')
  })

  it('não sai sem consentimento: só a urgência passa na frente', async () => {
    consent = null
    expect((await ask('posso aumentar a dose?')).statusCode).toBe(403)
  })
})

it('mensagem inválida é 400', async () => {
  expect((await ask('')).statusCode).toBe(400)
  expect((await ask(undefined)).statusCode).toBe(400)
  expect((await ask('a'.repeat(501))).statusCode).toBe(400)
})
