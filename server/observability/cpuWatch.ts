/**
 * Mede a CPU de cada invocação de `api/*` e avisa o Sentry quando passa do limiar.
 *
 * Por que existe: estourar a cota de CPU ativa do plano pausa TODAS as funções, inclusive a entrega
 * de lembretes de dose. Sem métrica por rota retida pela plataforma, um pico só é diagnosticável se
 * a própria função registrar o seu custo.
 *
 * Leitura do aviso (invariantes de plataforma):
 * - `process.cpuUsage()` é do PROCESSO. A instância atende requisições concorrentes, então `cpu_ms`
 *   é a CPU da instância durante a janela da invocação — `inflight_start`/`inflight_end` dizem
 *   quantas outras estavam em voo. Com `inflight` > 1, a conta pode ser de uma vizinha.
 * - `cold: true` = 1ª invocação da instância: `cpu_ms` cobre o processo inteiro desde que subiu
 *   (bootstrap + imports pesados, que rodam antes do handler). Limiar próprio (`CPU_WARN_COLD_MS`,
 *   padrão 3 s): todo cold start passa de 1 s e afogaria o sinal das invocações quentes.
 * - `cpuUsage()` NÃO conta processos filhos. Rota que delega trabalho a um filho (o Chromium do
 *   relatório) usa `wallClock: true`: avisa também pela duração, e `trigger` diz qual limiar passou.
 *
 * Nunca derruba a função: toda falha de medição ou de envio é engolida; erro do handler repropaga
 * intacto. O aviso não carrega token, id de usuário, e-mail nem IP — só rota, contadores e status.
 */
import { captureServerEvent, flushSentry, initSentry } from './sentry.js'

type CpuUsage = ReturnType<typeof process.cpuUsage>

const DEFAULT_THRESHOLD_MS = 1000
/** Cold start custa ~1,0–1,5 s de CPU (bootstrap + imports, medido em produção): limiar próprio. */
const DEFAULT_COLD_THRESHOLD_MS = 3000
const JOB_PATTERN = /^[a-z0-9_-]{1,40}$/i

let coldStart = true
let inflight = 0

interface ReqLike {
  headers?: Record<string, unknown>
  query?: Record<string, unknown>
}

interface ResLike {
  statusCode?: number
}

function envMs(name: string, fallback: number): number {
  const raw = Number(process.env[name])
  return Number.isFinite(raw) && raw > 0 ? raw : fallback
}

function thresholdMs(cold: boolean): number {
  return cold ? envMs('CPU_WARN_COLD_MS', DEFAULT_COLD_THRESHOLD_MS) : envMs('CPU_WARN_MS', DEFAULT_THRESHOLD_MS)
}

function pickJob(query: Record<string, unknown> | undefined): string | undefined {
  if (!query) return undefined
  for (const key of ['job', 'resource', 'action']) {
    const value = query[key]
    if (typeof value === 'string' && JOB_PATTERN.test(value)) return value
  }
  return undefined
}

function safeCpuUsage(prev?: CpuUsage): CpuUsage | null {
  try {
    return prev ? process.cpuUsage(prev) : process.cpuUsage()
  } catch {
    return null
  }
}

interface Measurement {
  route: string
  req: ReqLike | undefined
  res: ResLike | undefined
  cpu: CpuUsage
  startedAt: number
  inflightStart: number
  inflightEnd: number
  /** Handler lançou: o `statusCode` de `res` ainda é o default (200) e não diz nada. */
  threw: boolean
  cold: boolean
  wallClock: boolean
}

async function reportIfExpensive(m: Measurement): Promise<void> {
  try {
    const cpuMs = Math.round((m.cpu.user + m.cpu.system) / 1000)
    const durationMs = Date.now() - m.startedAt
    const limit = thresholdMs(m.cold)
    const trigger = cpuMs > limit ? 'cpu' : m.wallClock && durationMs > limit ? 'duration' : null
    if (!trigger) return
    const statusCode = !m.threw && typeof m.res?.statusCode === 'number' ? m.res.statusCode : null
    initSentry()
    captureServerEvent('[cpu] invocação cara', {
      level: 'warning',
      job: pickJob(m.req?.query),
      extras: {
        route: m.route,
        cpu_ms: cpuMs,
        duration_ms: durationMs,
        trigger,
        statusCode,
        has_auth: typeof m.req?.headers?.authorization === 'string',
        inflight_start: m.inflightStart,
        inflight_end: m.inflightEnd,
        cold: m.cold,
      },
    })
    await flushSentry()
  } catch {
    // Observabilidade nunca derruba a função.
  }
}

export interface CpuWatchOptions {
  /** Avisa também pela duração — para rotas cujo custo roda num processo filho, invisível ao `cpuUsage()`. */
  wallClock?: boolean
}

/** Envolve o handler de uma função de `api/` com a medição de CPU. Transparente para o chamador. */
export function withCpuWatch<Req, Res, R>(
  route: string,
  handler: (req: Req, res: Res) => Promise<R> | R,
  options: CpuWatchOptions = {}
) {
  const wallClock = options.wallClock === true
  return async function cpuWatchedHandler(req: Req, res: Res): Promise<R> {
    const cold = coldStart
    coldStart = false
    inflight += 1
    const inflightStart = inflight
    const startedAt = Date.now()
    // Na 1ª invocação, sem baseline: a leitura absoluta inclui o carregamento do módulo.
    const baseline = cold ? undefined : safeCpuUsage()
    const measurable = cold || baseline !== null

    const finish = async (threw: boolean) => {
      const cpu = measurable ? safeCpuUsage(baseline ?? undefined) : null
      // Sai da contagem ANTES do envio: o flush é I/O e não pode inflar o `inflight` das vizinhas.
      const inflightEnd = inflight
      inflight -= 1
      if (!cpu) return
      await reportIfExpensive({
        route,
        req: req as ReqLike | undefined,
        res: res as ResLike | undefined,
        cpu,
        startedAt,
        inflightStart,
        inflightEnd,
        threw,
        cold,
        wallClock,
      })
    }

    let result: R
    try {
      result = await handler(req, res)
    } catch (error) {
      await finish(true)
      throw error
    }
    await finish(false)
    return result
  }
}

/** Só para teste: zera o estado da instância. */
export function _resetCpuWatchForTests({ cold }: { cold: boolean }): void {
  coldStart = cold
  inflight = 0
}
