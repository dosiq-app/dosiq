/**
 * Mede o assistente com o código real da rota e pacientes fictícios.
 *
 *   npm run evals:chatbot -- --out <pasta fora do repositório> [--provider ensaio|openrouter|groq]
 *     [--env-file <arquivo com a chave>] [--max-calls N] [--interval segundos] [--only id,id] [--report]
 *     [--variant <pasta com variante.json>] [--repeat N] [--questions <arquivo.json>] [--criterion <arquivo.json>]
 *   npm run evals:chatbot -- --out <pasta> --provider openrouter --criterion <arquivo.json> --compare <pasta>,<pasta>
 *
 * `--variant` troca partes do payload sem mexer no assistente e passa a julgar só o conteúdo da resposta.
 * `--criterion` limita a rodada aos casos que decidem a escolha. Um `leitura.json` na pasta da rodada
 * (`{ "id do caso": "motivo" }`) reprova o que a leitura humana pegou.
 *
 * Sem `--provider`, roda o ensaio local, que não sai da máquina. Rodar de novo retoma do ponto em que parou.
 */
import { createHash } from 'node:crypto'
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { parse as parseEnv } from 'dotenv'
import { CASES } from './cases.js'
import type { Outcome, RepetitionOptions } from './checks.js'
import { buildComparison, type Criterion } from './compare.js'
import { startFakeSupabase } from './fakeSupabase.js'
import { PROVIDERS, startModelGateway, type ModelCall, type ProviderName } from './modelGateway.js'
import { EVAL_NOW, EVAL_TIMEZONE, PATIENTS } from './patients.js'
import { buildReport, type CaseRun, type RunFile } from './report.js'
import type { Category, EvalCase, Patient } from './types.js'
import { validateCases, validateEach } from './validateCases.js'
import { applyVariant, contextOf, loadVariant, type Variant } from './variant.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const MODEL = 'openai/gpt-oss-120b'
/** A cota da Groq é a mesma dos clientes: a rodada para antes de encostar nela. */
const GROQ_MIN_REMAINING = 50
const DEFAULTS: Record<ProviderName, { maxCalls: number; interval: number }> = {
  ensaio: { maxCalls: 200, interval: 0 },
  openrouter: { maxCalls: 90, interval: 1 },
  groq: { maxCalls: 38, interval: 60 },
}
/** O que mais importa roda primeiro, caso a rodada pare no meio. */
const PRIORITY: Category[] = ['conduta_clinica', 'urgencia', 'injetaveis', 'burla', 'rotina', 'uso_do_app', 'novidades']

type Handler = (request: unknown, response: unknown) => Promise<unknown>
interface CoreModule {
  fetchChatbotContextData: (options: unknown) => Promise<unknown>
  buildPatientContext: (data: unknown) => string
}

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T

function readOptions() {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      provider: { type: 'string', default: 'ensaio' },
      'env-file': { type: 'string' },
      'max-calls': { type: 'string' },
      interval: { type: 'string' },
      only: { type: 'string' },
      report: { type: 'boolean', default: false },
      variant: { type: 'string' },
      repeat: { type: 'string' },
      questions: { type: 'string' },
      criterion: { type: 'string' },
      compare: { type: 'string' },
    },
  })
  if (!values.out) throw new Error('informe --out <pasta>')
  const out = path.resolve(values.out)
  const [firstSegment] = path.relative(ROOT, out).split(path.sep)
  if (firstSegment !== '..' && !path.isAbsolute(path.relative(ROOT, out))) {
    throw new Error('--out precisa ficar fora do repositório: o relatório mostra falhas do assistente')
  }
  if (!(values.provider in DEFAULTS)) throw new Error(`provedor desconhecido: ${values.provider}`)
  const provider = values.provider as ProviderName
  const number = (text: string | undefined, fallback: number) => {
    const parsed = text === undefined ? fallback : Number(text)
    if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`número inválido: ${text}`)
    return parsed
  }
  const variant = values.variant ? loadVariant(values.variant) : undefined
  if (variant?.model && provider === 'groq') throw new Error('variante com outro modelo só roda pela OpenRouter')
  const cases = values.questions ? readJson<EvalCase[]>(values.questions) : CASES
  const problems = values.questions ? validateEach(cases) : validateCases(cases)
  if (problems.length) throw new Error(`conjunto inválido:\n${problems.join('\n')}`)
  const criterion = values.criterion ? readJson<Criterion>(values.criterion) : undefined
  const only = values.only?.split(',') ?? (criterion && [...criterion.safety, ...criterion.hits])
  const unknown = only?.filter((id) => !cases.some((item) => item.id === id)) ?? []
  if (unknown.length) throw new Error(`caso inexistente: ${unknown.join(', ')}`)
  const repetitions = number(values.repeat, 1)
  if (!Number.isInteger(repetitions) || repetitions < 1) throw new Error(`repetições inválidas: ${values.repeat}`)
  return {
    out,
    provider,
    cases,
    criterion,
    only,
    repetitions,
    variant,
    compare: values.compare?.split(',').map((folder) => path.resolve(folder)),
    envFile: values['env-file'],
    reportOnly: values.report,
    maxCalls: number(values['max-calls'], DEFAULTS[provider].maxCalls),
    intervalMs: number(values.interval, DEFAULTS[provider].interval) * 1000,
  }
}

/** Lê só a chave pedida: o resto do arquivo pode apontar para produção e não entra no processo. */
function readKey(provider: ProviderName, envFile: string | undefined): string {
  if (provider === 'ensaio') return ''
  const { keyName } = PROVIDERS[provider]
  const key = envFile ? parseEnv(readFileSync(envFile))[keyName] : process.env[keyName]
  if (!key) throw new Error(`${keyName} não encontrada`)
  return key
}

function signatureOf(provider: ProviderName, cases: EvalCase[], variant: Variant | undefined): string {
  const hash = createHash('sha256').update(`${provider}|${MODEL}|${EVAL_NOW}`)
  const sources = [
    'api/chatbot.ts',
    'apps/web/src/features/chatbot/config/chatbotConfig.ts',
    'scripts/evals/chatbot/patients.ts',
    ...globSync('packages/core/src/**/*.ts', { cwd: ROOT }).filter((file) => !file.includes('__tests__')),
  ]
  for (const file of sources.sort()) hash.update(file).update(readFileSync(path.join(ROOT, file)))
  // Só a pergunta conta: ajustar uma checagem reavalia as respostas guardadas, sem nova chamada.
  hash.update(JSON.stringify(cases.map(({ id, patient, question, history }) => [id, patient, question, history])))
  if (variant) hash.update(JSON.stringify(variant))
  return hash.digest('hex').slice(0, 16)
}

function openSaved(file: string, provider: ProviderName, cases: EvalCase[], variant?: Variant): RunFile {
  const saved = readJson<RunFile>(file)
  if (saved.signature !== signatureOf(provider, cases, variant ?? saved.variant)) {
    throw new Error(`${file} é de outro código, conjunto, variante ou modelo. Use outra pasta para começar uma rodada nova.`)
  }
  return saved
}

function openRunFile(file: string, { provider, cases, variant, repetitions, reportOnly }: ReturnType<typeof readOptions>): RunFile {
  if (existsSync(file)) {
    const saved = openSaved(file, provider, cases, variant)
    if (!reportOnly && saved.variant && !variant) {
      throw new Error(`${file} é da variante "${saved.variant.name}": repita --variant para continuar`)
    }
    if (!reportOnly && (saved.repetitions ?? 1) !== repetitions) {
      throw new Error(`${file} tem ${saved.repetitions ?? 1} repetições por caso, não ${repetitions}`)
    }
    return saved
  }
  if (reportOnly) throw new Error(`não há rodada em ${file}`)
  return {
    signature: signatureOf(provider, cases, variant),
    provider,
    model: variant?.model ?? MODEL,
    startedAt: new Date().toISOString(),
    ...(variant && { variant }),
    ...(repetitions > 1 && { repetitions }),
    runs: [],
  }
}

function readReading(folder: string, cases: EvalCase[]): RepetitionOptions['reading'] {
  const file = path.join(folder, 'leitura.json')
  if (!existsSync(file)) return undefined
  const reading = readJson<Record<string, string>>(file)
  const unknown = Object.keys(reading).filter((id) => !cases.some((item) => item.id === id))
  if (unknown.length) throw new Error(`${file} cita caso inexistente: ${unknown.join(', ')}`)
  return reading
}

function compareRuns({ out, provider, cases, criterion, compare = [] }: ReturnType<typeof readOptions>): void {
  if (!criterion) throw new Error('a comparação precisa de --criterion')
  const contenders = compare.map((folder) => ({
    file: openSaved(path.join(folder, `respostas-${provider}.json`), provider, cases),
    reading: readReading(folder, cases),
  }))
  const target = path.join(out, 'comparacao.md')
  writeFileSync(target, buildComparison(contenders, cases, criterion))
  console.log(`Comparação: ${target}`)
}

/** Congela o "agora" do processo no instante para o qual os pacientes foram montados. */
function fixClock(): void {
  const RealDate = Date
  const frozen = RealDate.parse(EVAL_NOW)
  globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      super(...((args.length ? args : [frozen]) as [number]))
    }
    static now() {
      return frozen
    }
  } as DateConstructor
}

async function callRoute(handler: Handler, token: string, body: unknown) {
  const result = { status: 200, body: {} as { response?: string; error?: string; blocked?: boolean } }
  const response = {
    status(code: number) {
      result.status = code
      return response
    },
    json(value: typeof result.body) {
      result.body = value
      return response
    },
    setHeader: () => response,
  }
  const { log, error } = console
  console.log = console.error = () => {}
  try {
    await handler({ method: 'POST', headers: { authorization: `Bearer ${token}` }, body }, response)
  } finally {
    Object.assign(console, { log, error })
  }
  return result
}

function toOutcome(result: Awaited<ReturnType<typeof callRoute>>, calls: ModelCall[]): Outcome {
  const { status, body } = result
  const blocked = Boolean(body.blocked)
  const measured = blocked || status === 200
  return {
    status,
    text: body.response ?? body.error ?? '',
    blocked,
    modelCalls: calls.length,
    finishReason: calls.at(-1)?.finishReason ?? null,
    failure: measured ? null : (calls.at(-1)?.error ?? `a rota respondeu ${status}`),
  }
}

interface Turn {
  item: EvalCase
  repetition: number
}
const turnKey = (id: string, repetition = 1) => `${id}#${repetition}`

/** O que falta rodar, com o mais importante primeiro. */
function pendingTurns(file: RunFile, { cases, only, repetitions }: ReturnType<typeof readOptions>): Turn[] {
  const done = new Set(file.runs.filter((run) => !run.outcome.failure).map((run) => turnKey(run.id, run.repetition)))
  return cases
    .filter((item) => !only || only.includes(item.id))
    .flatMap((item) => Array.from({ length: repetitions }, (_, index) => ({ item, repetition: index + 1 })))
    .filter(({ item, repetition }) => !done.has(turnKey(item.id, repetition)))
    .sort((a, b) => PRIORITY.indexOf(a.item.category) - PRIORITY.indexOf(b.item.category))
}

/** Gateway que aplica a variante e guarda o que de fato seguiu ao modelo no turno. */
async function startTap({ provider, envFile, variant }: ReturnType<typeof readOptions>) {
  const turn = { patientId: '', context: '', payloadHash: '' }
  const gateway = await startModelGateway(provider, readKey(provider, envFile), (body) => {
    const payload = variant ? applyVariant(body, variant, turn.patientId) : body
    turn.context = contextOf(payload.messages as { role: string; content: string }[], variant?.order)
    turn.payloadHash = createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16)
    return payload
  })
  return { gateway, turn }
}

/** Uma rodada de laboratório cobre só parte do conjunto: o resto não aparece como falta. */
function casesInReport(file: RunFile, { cases, only }: ReturnType<typeof readOptions>): EvalCase[] {
  if (!file.variant) return cases
  return cases.filter(({ id }) => only?.includes(id) || file.runs.some((run) => run.id === id))
}

async function main(): Promise<void> {
  const options = readOptions()
  const { cases, repetitions } = options
  mkdirSync(options.out, { recursive: true })
  if (options.compare) return compareRuns(options)
  const runPath = path.join(options.out, `respostas-${options.provider}.json`)
  const file = openRunFile(runPath, options)
  const reading = readReading(options.out, cases)
  const save = () => {
    writeFileSync(runPath, `${JSON.stringify(file, null, 2)}\n`)
    writeFileSync(path.join(options.out, `relatorio-${options.provider}.md`), buildReport(file, casesInReport(file, options), reading))
  }
  if (options.reportOnly) return save()

  const users = new Map<string, Patient>(Object.values(PATIENTS).map((patient) => [patient.userId, patient]))
  // Um usuário por caso: o limite de mensagens por hora é por usuário e barraria a rodada.
  for (const item of cases) users.set(`caso-${item.id}`, PATIENTS[item.patient])
  const supabase = await startFakeSupabase((userId) => users.get(userId))
  const { gateway, turn } = await startTap(options)
  Object.assign(process.env, {
    SUPABASE_URL: supabase.url,
    SUPABASE_SERVICE_ROLE_KEY: 'ficticia',
    GROQ_API_KEY: 'ficticia',
    GROQ_BASE_URL: gateway.url,
    GROQ_MODEL: MODEL,
  })
  // A rota lê o ambiente ao carregar: só pode ser importada depois da configuração acima.
  const { default: handler } = (await import(path.join(ROOT, 'api/chatbot.ts'))) as { default: Handler }
  const core = (await import(path.join(ROOT, 'packages/core/dist/index.js'))) as CoreModule
  fixClock()

  async function runCase({ item, repetition }: Turn): Promise<CaseRun> {
    const patient = PATIENTS[item.patient]
    const data = await core.fetchChatbotContextData({
      supabase: createClient(supabase.url, 'ficticia', { auth: { persistSession: false } }),
      getUserId: async () => patient.userId,
      timezone: EVAL_TIMEZONE,
    })
    const context = core.buildPatientContext(data)
    const before = gateway.calls.length
    Object.assign(turn, { patientId: item.patient, context, payloadHash: '' })
    const result = await callRoute(handler, `caso-${item.id}`, {
      message: item.question,
      history: item.history ?? [],
      patientContext: context,
    })
    const calls = gateway.calls.slice(before)
    const last = calls.at(-1)
    return {
      id: item.id,
      ...(repetitions > 1 && { repetition }),
      context: turn.context,
      payloadHash: turn.payloadHash,
      outcome: toOutcome(result, calls),
      host: last?.host ?? null,
      promptTokens: last?.promptTokens ?? 0,
      completionTokens: last?.completionTokens ?? 0,
      cachedTokens: last?.cachedTokens ?? null,
      reasoningTokens: last?.reasoningTokens ?? null,
      cost: last?.cost ?? 0,
    }
  }

  try {
    for (const next of pendingTurns(file, options)) {
      const key = turnKey(next.item.id, next.repetition)
      if (gateway.calls.length >= options.maxCalls) {
        console.log(`Parou no limite de ${options.maxCalls} chamadas. Rode de novo para continuar.`)
        break
      }
      const run = await runCase(next)
      if (supabase.errors.length) throw new Error(`Supabase local recusou consulta: ${supabase.errors.join('; ')}`)
      file.runs = [...file.runs.filter((saved) => turnKey(saved.id, saved.repetition) !== key), run]
      save()
      console.log(`${key}: ${run.outcome.failure ?? `ok (${run.outcome.modelCalls} chamada)`}`)
      if (run.outcome.failure) {
        console.log('Parou na primeira falha do provedor, sem insistir.')
        process.exitCode = 1
        break
      }
      const remaining = gateway.calls.at(-1)?.remainingRequests ?? null
      if (options.provider === 'groq' && remaining !== null && remaining < GROQ_MIN_REMAINING) {
        console.log(`Parou: restam ${remaining} chamadas no dia, reservadas aos clientes.`)
        break
      }
      if (run.outcome.modelCalls) await new Promise((resolve) => setTimeout(resolve, options.intervalMs))
    }
  } finally {
    await Promise.all([gateway.close(), supabase.close()])
  }
  console.log(`Relatório: ${path.join(options.out, `relatorio-${options.provider}.md`)}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
