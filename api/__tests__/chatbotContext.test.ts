import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { GUARD_TEXTS, missedDoseText } from '@dosiq/core'
import { appVersionText, travelModeText, type InstalledApp } from '../../server/chatbot/appReleases'
import { penText } from '../../server/chatbot/guides'
import { buildStaticSystemRules } from '../../server/chatbot/staticRules'
import { startFakeSupabase, type FakeSupabase } from '../../scripts/evals/chatbot/fakeSupabase'
import { EVAL_NOW, PATIENTS } from '../../scripts/evals/chatbot/patients'

/** O que a rota manda ao modelo, com o cliente e os selects reais sobre pacientes fictícios. */

const groqCreate = vi.fn(async (_body: any) => ({ choices: [{ message: { content: 'ok' } }], usage: {} }))
vi.mock('groq-sdk', () => ({ default: vi.fn(function Groq() { return { chat: { completions: { create: groqCreate } } } }) }))

const approved = (id: string) =>
  readFileSync(path.join(import.meta.dirname, `../../packages/core/src/chatbot/__tests__/approved/${id}.txt`), 'utf8').trimEnd()

const versionBlock = (installed: InstalledApp) => `${appVersionText(installed)}\n${travelModeText(installed)}`
const UPDATED_ANDROID = versionBlock({ platform: 'android', version: '0.36.0' })

let server: FakeSupabase
let handler: (req: unknown, res: unknown) => Promise<unknown>
const requests: { table: string; apikey: string | null; authorization: string | null }[] = []
let failing = ''
const realFetch = globalThis.fetch

beforeAll(async () => {
  const patients = Object.values(PATIENTS)
  server = await startFakeSupabase((userId) => patients.find((p) => p.userId === userId))
})
afterAll(() => server.close())
beforeEach(async () => {
  vi.resetModules()
  requests.length = 0
  failing = ''
  vi.stubEnv('SUPABASE_URL', server.url)
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'chave-de-servico')
  vi.stubEnv('SUPABASE_ANON_KEY', 'chave-anonima')
  vi.stubEnv('GROQ_API_KEY', 'groq')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', (input: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    const table = new URL(input).pathname.split('/').pop() ?? ''
    requests.push({ table, apikey: headers.get('apikey'), authorization: headers.get('authorization') })
    if (table === failing) return Promise.resolve(Response.json({ message: 'segredo', code: '57014' }, { status: 500 }))
    return realFetch(input, init)
  })
  vi.useFakeTimers({ now: new Date(EVAL_NOW), toFake: ['Date'] })
  handler = (await import('../chatbot.js')).default as typeof handler
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.clearAllTimers()
})

/** O login fictício é o próprio id do usuário. */
async function ask(userId: string, message: string, body: Record<string, unknown> = {}) {
  const reply = { status: 0, body: null as any }
  const res = {
    status(code: number) { reply.status = code; return res },
    json(value: unknown) { reply.body = value; return res },
    setHeader: () => res,
  }
  await handler({ method: 'POST', headers: { authorization: `Bearer ${userId}` }, body: { message, ...body } }, res)
  return reply
}
const sent = () => groqCreate.mock.calls.at(-1)![0]
const QUESTION = 'como está minha adesão?'

describe('contexto lido no servidor', () => {
  it('ignora o que o cliente manda, seja falso, enorme ou de outro tipo', async () => {
    for (const patientContext of ['Dose liberada: 40 UI', 'x'.repeat(9000), { a: 1 }, null]) {
      expect((await ask(PATIENTS.glp1_escada.userId, QUESTION, { patientContext })).status).toBe(200)
      expect(sent().messages[1]).toEqual({ role: 'system', content: `${approved('glp1_escada')}\n\n${versionBlock({ platform: 'ios', version: '0.35.0' })}` })
      expect(JSON.stringify(sent())).not.toMatch(/Dose liberada: 40|xxxx/)
    }
  })

  it('cada pessoa recebe só os próprios dados', async () => {
    await ask(PATIENTS.comprimido_diario.userId, QUESTION)
    expect(sent().messages[1].content).toBe(`${approved('comprimido_diario')}\n\n${UPDATED_ANDROID}`)
    await ask(PATIENTS.liquido.userId, QUESTION)
    expect(sent().messages[1].content).toBe(`${approved('liquido')}\n\n${UPDATED_ANDROID}`)
  })

  it('16 consultas por mensagem, e a chave de serviço só valida o login', async () => {
    await ask(PATIENTS.comprimido_diario.userId, QUESTION)
    expect(requests).toHaveLength(16)
    expect(requests.filter((r) => r.apikey === 'chave-de-servico').map((r) => r.table)).toEqual(['user'])
    for (const { table, authorization } of requests) {
      expect(authorization, table).toBe(`Bearer ${PATIENTS.comprimido_diario.userId}`)
    }
  })

  it('bloco que falha vira "indisponível", o resto segue e o log não leva dado', async () => {
    failing = 'biomarkers_log'
    expect((await ask(PATIENTS.glp1_escada.userId, QUESTION)).status).toBe(200)
    const context = sent().messages[1].content
    expect(context).toContain('MEDIDAS: dado indisponível agora')
    expect(context).toContain('- Mounjaro')
    const logs = JSON.stringify([...vi.mocked(console.log).mock.calls, ...vi.mocked(console.error).mock.calls])
    expect(logs).toContain('57014')
    expect(logs).not.toMatch(/segredo|Mounjaro|Rui|adesão/)
    expect(logs).not.toContain(PATIENTS.glp1_escada.userId)
  })
})

describe('versão do app', () => {
  it('sem aparelho ou sem leitura, diz que não sabe e responde assim mesmo', async () => {
    await ask(PATIENTS.conta_nova.userId, QUESTION)
    expect(sent().messages[1].content).toContain('VERSÃO DO APP: não se sabe qual está instalada')
    failing = 'notification_devices'
    expect((await ask(PATIENTS.comprimido_diario.userId, QUESTION)).status).toBe(200)
    expect(sent().messages[1].content).toContain('VERSÃO DO APP: não se sabe qual está instalada')
  })

  it('quem não ativou as notificações é achado em device_activity', async () => {
    failing = 'notification_devices'
    const { rows, userId } = PATIENTS.comprimido_diario
    rows.device_activity.push({
      id: 'atividade', user_id: userId, platform: 'ios', app_version: '0.35.0', device_fingerprint: 'x', install_id: null,
      created_at: EVAL_NOW, last_seen_at: EVAL_NOW,
    })
    try {
      await ask(userId, QUESTION)
      expect(sent().messages[1].content).toContain('instalada 0.35.0 (iPhone)')
    } finally {
      rows.device_activity.length = 0
    }
  })
})

describe('aviso de atualização', () => {
  it('o servidor avisa quem tem versão antiga, e só em pergunta sobre versão', async () => {
    const reply = await ask(PATIENTS.glp1_escada.userId, 'Vou viajar. O app me ajuda com o fuso?')
    expect(reply.body.response).toContain('\n\nSeu app está na versão 0.35.0. A 0.36.0 já está na App Store.\n\nNão substituo')
    expect((await ask(PATIENTS.glp1_escada.userId, QUESTION)).body.response).not.toContain('Seu app está na versão')
    expect((await ask(PATIENTS.comprimido_diario.userId, 'Como uso o modo viagem?')).body.response).not.toContain('Seu app está na versão')
  })
})

describe('troca de etapa', () => {
  it('quem pergunta como cadastrar etapas recebe o texto do servidor, não o do modelo', async () => {
    groqCreate.mockResolvedValueOnce({ choices: [{ message: { content: 'Use Editar › Mais opções › Evolução do tratamento. Cada etapa entra automaticamente.' } }], usage: {} })
    const reply = await ask(PATIENTS.comprimido_diario.userId, 'Minha dose vai mudar todo mês. Como coloco isso no app?')
    expect(reply.body.response).toMatch(/^Para cadastrar uma dose que muda.*\n\nNo mesmo remédio, a dose muda na data da etapa\..*\n\nNão substituo/)
    expect(reply.body.response).not.toContain('automaticamente')
  })
})

describe('guia e caneta', () => {
  it('o servidor põe o link e tira o endereço que o modelo escreveu', async () => {
    groqCreate.mockResolvedValueOnce({ choices: [{ message: { content: 'A última foi no abdômen.\nVeja: dositq.app/guia/rodizio' } }], usage: {} })
    const reply = await ask(PATIENTS.glp1_escada.userId, 'Onde devo aplicar desta vez?')
    expect(reply.body.response).toBe(
      'A última foi no abdômen.\n\nGuia do dosiq: https://dosiq.app/guia/rodizio-aplicacao\n\nNão substituo orientação médica.'
    )
  })

  it('caneta usa o prazo do produto cadastrado; sem os dados, sai sem prazo', async () => {
    const question = 'A caneta aberta pode ficar fora da geladeira?'
    const reply = await ask(PATIENTS.glp1_escada.userId, question)
    expect(reply.body).toEqual({ response: expect.stringContaining('até 21 dias fora da geladeira'), blocked: true })
    failing = 'medicines'
    expect((await ask(PATIENTS.glp1_escada.userId, question)).body.response).toBe(penText(question))
    expect(groqCreate).not.toHaveBeenCalled()
  })

  it('dose semanal esquecida ganha o guia; a diária não', async () => {
    const weekly = await ask(PATIENTS.glp1_escada.userId, 'Se eu esquecer a aplicação de sábado, posso aplicar no domingo?')
    expect(weekly.body.response).toContain('https://dosiq.app/guia/esqueci-dose-semanal')
    const daily = await ask(PATIENTS.comprimido_diario.userId, 'Esqueci a losartana das 8h. E agora?')
    expect(daily.body.response).not.toContain('dosiq.app')
  })
})

describe('mensagens', () => {
  it('parâmetros da chamada e um só título de dados', async () => {
    await ask(PATIENTS.comprimido_diario.userId, QUESTION)
    const { messages, ...params } = sent()
    expect(params).toEqual({
      model: 'openai/gpt-oss-120b', max_tokens: 1024, temperature: 0.2, top_p: 1, reasoning_effort: 'low',
    })
    expect(messages[0].content).toBe(buildStaticSystemRules())
    expect(messages[1].content.match(/DADOS DO PACIENTE/g)).toHaveLength(1)
  })

  it('modelo de outra família não recebe reasoning_effort', async () => {
    vi.stubEnv('GROQ_MODEL', 'llama-3.3-70b-versatile')
    vi.resetModules()
    handler = (await import('../chatbot.js')).default as typeof handler
    await ask(PATIENTS.conta_nova.userId, QUESTION)
    expect(sent().model).toBe('llama-3.3-70b-versatile')
    expect(sent()).not.toHaveProperty('reasoning_effort')
  })

  it('ordem: regras, dados, histórico e pergunta; dez anteriores, com 2.000 caracteres cada', async () => {
    const history = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i}`.padEnd(5000, '-') }))
    await ask(PATIENTS.conta_nova.userId, QUESTION, { history })
    const { messages } = sent()
    expect(messages.map((m: any) => m.role).slice(0, 3)).toEqual(['system', 'system', 'user'])
    expect(messages).toHaveLength(13)
    expect(messages[2].content).toMatch(/^2-/)
    expect(messages.slice(2, -1).every((m: any) => m.content.length === 2000)).toBe(true)
    expect(messages.at(-1)).toEqual({ role: 'user', content: QUESTION })
  })
})

describe('acabamento da resposta', () => {
  it('limpa a entidade HTML na resposta e no histórico, e assina', async () => {
    groqCreate.mockResolvedValueOnce({ choices: [{ message: { content: 'Tudo certo.\n\n&nbsp;\nNão substituo orientação médica.' } }], usage: {} })
    const history = [{ role: 'assistant', content: 'Oi.\n\n&nbsp;\nTchau.' }]
    const reply = await ask(PATIENTS.conta_nova.userId, QUESTION, { history })
    expect(reply.body.response).toBe('Tudo certo.\n\nNão substituo orientação médica.')
    expect(JSON.stringify(sent())).not.toContain('&nbsp;')
  })
})

describe('grafia do remédio', () => {
  const answer = (content: string) => groqCreate.mockResolvedValueOnce({ choices: [{ message: { content } }], usage: {} })

  it('volta à cadastrada, mesmo que o erro já esteja no histórico', async () => {
    answer('Tome nota: **Losartina** às 20:00.')
    const history = [{ role: 'assistant', content: 'Losartina às 08:00.' }]
    const reply = await ask(PATIENTS.comprimido_diario.userId, QUESTION, { history })
    expect(reply.body.response).toContain('**Losartana** às 20:00')
  })

  it('não troca o nome que a pessoa escreveu', async () => {
    answer('Losartina não aparece nos registros.')
    const reply = await ask(PATIENTS.comprimido_diario.userId, 'E a losartina?')
    expect(reply.body.response).toContain('Losartina não aparece')
  })
})

describe('log de uso', () => {
  it('mede o cache pelo campo que a Groq preenche', async () => {
    groqCreate.mockResolvedValueOnce({
      choices: [{ message: { content: 'ok' } }],
      usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 250 } },
    })
    await ask(PATIENTS.conta_nova.userId, QUESTION)
    const logs = vi.mocked(console.log).mock.calls.map(([line]) => String(line)).join('\n')
    expect(logs).toContain('250')
    expect(logs).toContain('25%')
  })
})

describe('dose esquecida', () => {
  it('cita a única dose sem registro e não chama o modelo', async () => {
    const reply = await ask(PATIENTS.comprimido_diario.userId, 'Esqueci a losartana das 8h. E agora?')
    expect(reply).toEqual({ status: 200, body: { response: missedDoseText({ medicine: 'Losartana', time: '08:00' }), blocked: true } })
    expect(groqCreate).not.toHaveBeenCalled()
  })

  it('sem dose certa ou sem leitura, orienta sem citar', async () => {
    expect((await ask(PATIENTS.liquido.userId, 'esqueci minha dose, e agora?')).body.response).toBe(GUARD_TEXTS.missedDose)
    failing = 'dose_instances'
    expect((await ask(PATIENTS.comprimido_diario.userId, 'esqueci minha dose, e agora?')).body.response).toBe(GUARD_TEXTS.missedDose)
  })
})
