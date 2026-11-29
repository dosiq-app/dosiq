import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockCapture = vi.fn()
const mockFlush = vi.fn(async () => {})
const mockInit = vi.fn()
vi.mock('../sentry.js', () => ({
  initSentry: () => mockInit(),
  captureServerEvent: (...a: unknown[]) => mockCapture(...a),
  flushSentry: () => mockFlush(),
}))

const { withCpuWatch, _resetCpuWatchForTests } = await import('../cpuWatch.js')

/** `process.cpuUsage` fake: `total` = CPU acumulada do processo em µs; com `prev`, devolve o delta. */
type CpuUsage = ReturnType<typeof process.cpuUsage>

let totalUs = 0
function cpuUsageFake(prev?: CpuUsage): CpuUsage {
  if (prev) return { user: totalUs - prev.user - prev.system, system: 0 }
  return { user: totalUs, system: 0 }
}

function fakeRes(status = 200) {
  return { statusCode: status }
}

function fakeReq(over: Record<string, unknown> = {}) {
  return { headers: { authorization: 'Bearer segredo-jwt', 'x-forwarded-for': '9.9.9.9' }, query: {}, ...over }
}

const ORIGINAL_THRESHOLD = process.env.CPU_WARN_MS
const ORIGINAL_COLD = process.env.CPU_WARN_COLD_MS

beforeEach(() => {
  mockCapture.mockReset()
  mockFlush.mockReset()
  mockFlush.mockImplementation(async () => {})
  mockInit.mockReset()
  totalUs = 0
  vi.spyOn(process, 'cpuUsage').mockImplementation(cpuUsageFake as typeof process.cpuUsage)
  _resetCpuWatchForTests({ cold: false })
  delete process.env.CPU_WARN_MS
  delete process.env.CPU_WARN_COLD_MS
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.clearAllTimers()
  if (ORIGINAL_THRESHOLD === undefined) delete process.env.CPU_WARN_MS
  else process.env.CPU_WARN_MS = ORIGINAL_THRESHOLD
  if (ORIGINAL_COLD === undefined) delete process.env.CPU_WARN_COLD_MS
  else process.env.CPU_WARN_COLD_MS = ORIGINAL_COLD
})

describe('withCpuWatch — aviso de CPU cara (spec 132, PO-132-4)', () => {
  it('acima do limiar ⇒ 1 aviso com rota, job, CPU, duração, status e has_auth', async () => {
    const handler = withCpuWatch('ops', async (_req: unknown, res: { statusCode: number }) => {
      totalUs += 1_500_000
      res.statusCode = 200
      return 'ok'
    })
    const out = await handler(fakeReq({ query: { job: 'prune_execute' } }), fakeRes())

    expect(out).toBe('ok')
    expect(mockCapture).toHaveBeenCalledTimes(1)
    const [message, ctx] = mockCapture.mock.calls[0] as [string, { level: string; job?: string; extras: Record<string, unknown> }]
    expect(message).toBe('[cpu] invocação cara')
    expect(ctx.level).toBe('warning')
    expect(ctx.job).toBe('prune_execute')
    expect(ctx.extras).toMatchObject({ route: 'ops', cpu_ms: 1500, statusCode: 200, has_auth: true, cold: false, inflight_start: 1, inflight_end: 1 })
    expect(typeof ctx.extras.duration_ms).toBe('number')
    expect(mockInit).toHaveBeenCalledTimes(1)
    expect(mockFlush).toHaveBeenCalledTimes(1)
  })

  it('abaixo do limiar ⇒ nenhum aviso, nem init/flush do Sentry', async () => {
    const handler = withCpuWatch('notify', async () => {
      totalUs += 900_000
    })
    await handler(fakeReq(), fakeRes())
    expect(mockCapture).not.toHaveBeenCalled()
    expect(mockFlush).not.toHaveBeenCalled()
  })

  it('aviso por CPU marca trigger "cpu"', async () => {
    const handler = withCpuWatch('notify', async () => {
      totalUs += 1_500_000
    })
    await handler(fakeReq(), fakeRes())
    expect((mockCapture.mock.calls[0][1] as { extras: Record<string, unknown> }).extras.trigger).toBe('cpu')
  })

  it('wallClock: CPU do Node baixa mas duração acima do limiar ⇒ avisa com trigger "duration" (Chromium é filho)', async () => {
    let now = 10_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const handler = withCpuWatch(
      'report',
      async () => {
        totalUs += 50_000
        now += 2_500
      },
      { wallClock: true }
    )
    await handler(fakeReq(), fakeRes(204))
    expect(mockCapture).toHaveBeenCalledTimes(1)
    expect((mockCapture.mock.calls[0][1] as { extras: Record<string, unknown> }).extras).toMatchObject({
      route: 'report',
      trigger: 'duration',
      cpu_ms: 50,
      duration_ms: 2500,
    })
  })

  it('sem wallClock, duração longa com CPU baixa ⇒ nenhum aviso', async () => {
    let now = 10_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const handler = withCpuWatch('notify', async () => {
      totalUs += 50_000
      now += 30_000
    })
    await handler(fakeReq(), fakeRes())
    expect(mockCapture).not.toHaveBeenCalled()
  })

  it('wallClock com duração abaixo do limiar ⇒ nenhum aviso', async () => {
    let now = 10_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const handler = withCpuWatch(
      'report',
      async () => {
        now += 400
      },
      { wallClock: true }
    )
    await handler(fakeReq(), fakeRes())
    expect(mockCapture).not.toHaveBeenCalled()
  })

  it('limiar via CPU_WARN_MS', async () => {
    process.env.CPU_WARN_MS = '100'
    const handler = withCpuWatch('notify', async () => {
      totalUs += 200_000
    })
    await handler(fakeReq(), fakeRes())
    expect(mockCapture).toHaveBeenCalledTimes(1)
  })

  it.each(['', 'abc', '0', '-5'])('CPU_WARN_MS inválido (%j) ⇒ limiar padrão de 1000 ms', async (v) => {
    process.env.CPU_WARN_MS = v
    const handler = withCpuWatch('notify', async () => {
      totalUs += 900_000
    })
    await handler(fakeReq(), fakeRes())
    expect(mockCapture).not.toHaveBeenCalled()

    const expensive = withCpuWatch('notify', async () => {
      totalUs += 1_100_000
    })
    await expensive(fakeReq(), fakeRes())
    expect(mockCapture).toHaveBeenCalledTimes(1)
  })

  it('1ª invocação da instância mede a CPU do processo inteiro (cold) — só na 1ª', async () => {
    _resetCpuWatchForTests({ cold: true })
    totalUs = 3_000_000 // carregamento do módulo (imports pesados) antes do handler
    const handler = withCpuWatch('report', async () => {
      totalUs += 100_000
    })
    await handler(fakeReq(), fakeRes(204))
    await handler(fakeReq(), fakeRes(204))

    expect(mockCapture).toHaveBeenCalledTimes(1)
    const ctx = mockCapture.mock.calls[0][1] as { extras: Record<string, unknown> }
    expect(ctx.extras).toMatchObject({ cold: true, cpu_ms: 3100, statusCode: 204 })
  })

  it('cold start típico (~1,3 s) fica abaixo do limiar de cold (3 s) ⇒ nenhum aviso', async () => {
    _resetCpuWatchForTests({ cold: true })
    totalUs = 1_300_000
    const handler = withCpuWatch('ops', async () => {
      totalUs += 50_000
    })
    await handler(fakeReq({ query: { job: 'brevo_contacts_sync' } }), fakeRes())
    expect(mockCapture).not.toHaveBeenCalled()
  })

  it('CPU_WARN_COLD_MS ajusta só o limiar de cold; quente segue em CPU_WARN_MS', async () => {
    // 500 < 900 < 1000: se o limiar de cold vazasse para a quente, a 2ª chamada avisaria.
    process.env.CPU_WARN_COLD_MS = '500'
    _resetCpuWatchForTests({ cold: true })
    totalUs = 1_300_000
    const handler = withCpuWatch('ops', async () => {})
    await handler(fakeReq(), fakeRes())
    expect(mockCapture).toHaveBeenCalledTimes(1)

    const warm = withCpuWatch('ops', async () => {
      totalUs += 900_000
    })
    await warm(fakeReq(), fakeRes())
    expect(mockCapture).toHaveBeenCalledTimes(1)
  })

  it('invocações sobrepostas ⇒ inflight_start/inflight_end refletem a concorrência', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    const slow = withCpuWatch('report', async () => {
      await gate
      totalUs += 1_200_000
    })
    const fast = withCpuWatch('notify', async () => {
      totalUs += 1_100_000
    })

    const p1 = slow(fakeReq(), fakeRes())
    await fast(fakeReq(), fakeRes())
    release()
    await p1

    const byRoute = Object.fromEntries(
      mockCapture.mock.calls.map((c) => {
        const extras = (c[1] as { extras: Record<string, unknown> }).extras
        return [extras.route, extras]
      })
    )
    // `fast` começou e terminou com `slow` em voo.
    expect(byRoute.notify).toMatchObject({ inflight_start: 2, inflight_end: 2 })
    // `slow` começou sozinha e terminou depois de `fast` sair da contagem.
    expect(byRoute.report).toMatchObject({ inflight_start: 1, inflight_end: 1 })
  })

  it('🔴 INV-2: o aviso não carrega token, user_id, e-mail nem IP', async () => {
    const handler = withCpuWatch('report', async () => {
      totalUs += 3_000_000
    })
    await handler(
      fakeReq({ query: { job: 'ana@exemplo.com', user_id: 'u-sintetico-01' }, body: { email: 'ana@exemplo.com' } }),
      fakeRes()
    )
    const serialized = JSON.stringify(mockCapture.mock.calls)
    expect(serialized).not.toMatch(/segredo-jwt|Bearer|9\.9\.9\.9|ana@exemplo|u-sintetico-01/)
    const ctx = mockCapture.mock.calls[0][1] as { job?: string; userId?: string }
    expect(ctx.job).toBeUndefined()
    expect(ctx.userId).toBeUndefined()
  })

  it.each([[{ job: ['a', 'b'] }], [{ job: { x: 1 } }], [{ job: 'com espaço' }], [{ job: 'x'.repeat(41) }]])(
    'job fora do formato (%j) ⇒ omitido',
    async (query) => {
      const handler = withCpuWatch('ops', async () => {
        totalUs += 2_000_000
      })
      await handler(fakeReq({ query }), fakeRes())
      expect((mockCapture.mock.calls[0][1] as { job?: string }).job).toBeUndefined()
    }
  )

  it('job vem de resource/action quando não há job', async () => {
    const handler = withCpuWatch('admin', async () => {
      totalUs += 2_000_000
    })
    await handler(fakeReq({ query: { resource: 'health' } }), fakeRes())
    expect((mockCapture.mock.calls[0][1] as { job?: string }).job).toBe('health')
  })

  it('sem headers e sem statusCode ⇒ has_auth false, statusCode null', async () => {
    const handler = withCpuWatch('telegram', async () => {
      totalUs += 2_000_000
    })
    await handler({}, {})
    expect((mockCapture.mock.calls[0][1] as { extras: Record<string, unknown> }).extras).toMatchObject({ has_auth: false, statusCode: null })
  })

  it('vizinha que começa durante o flush do aviso não conta a invocação que já respondeu', async () => {
    let releaseFlush!: () => void
    mockFlush.mockImplementation(
      () =>
        new Promise<void>((r) => {
          releaseFlush = r
        })
    )
    const expensive = withCpuWatch('report', async () => {
      totalUs += 2_000_000
    })
    const p1 = expensive(fakeReq(), fakeRes())
    await vi.waitFor(() => expect(mockFlush).toHaveBeenCalledTimes(1))
    mockFlush.mockImplementation(async () => {})
    const neighbor = withCpuWatch('notify', async () => {
      totalUs += 2_000_000
    })
    await neighbor(fakeReq(), fakeRes())
    releaseFlush()
    await p1
    expect((mockCapture.mock.calls[1][1] as { extras: Record<string, unknown> }).extras.inflight_start).toBe(1)
  })
})

describe('withCpuWatch — transparência (PO-132-5, INV-1)', () => {
  it('🔴 captura do Sentry lançando ⇒ handler devolve o mesmo resultado', async () => {
    mockCapture.mockImplementation(() => {
      throw new Error('sentry fora')
    })
    const handler = withCpuWatch('notify', async (_req: unknown, res: { statusCode: number }) => {
      totalUs += 5_000_000
      res.statusCode = 200
      return 'resposta'
    })
    const res = fakeRes()
    await expect(handler(fakeReq(), res)).resolves.toBe('resposta')
    expect(res.statusCode).toBe(200)
  })

  it('🔴 process.cpuUsage lançando ⇒ handler roda e responde normal', async () => {
    vi.spyOn(process, 'cpuUsage').mockImplementation(() => {
      throw new Error('cpuUsage indisponível')
    })
    const inner = vi.fn(async () => 'ok')
    const handler = withCpuWatch('notify', inner)
    await expect(handler(fakeReq(), fakeRes())).resolves.toBe('ok')
    expect(inner).toHaveBeenCalledTimes(1)
  })

  it('erro do handler repropaga intacto e o contador inflight volta a zero', async () => {
    const boom = new Error('handler quebrou')
    const failing = withCpuWatch('ops', async () => {
      throw boom
    })
    await expect(failing(fakeReq(), fakeRes())).rejects.toBe(boom)

    const next = withCpuWatch('ops', async () => {
      totalUs += 2_000_000
    })
    await next(fakeReq(), fakeRes())
    expect((mockCapture.mock.calls[0][1] as { extras: Record<string, unknown> }).extras.inflight_start).toBe(1)
  })

  it('handler cuja CPU passa do limiar e lança ⇒ avisa e repropaga', async () => {
    const boom = new Error('lento e quebrado')
    const failing = withCpuWatch('ops', async () => {
      totalUs += 2_000_000
      throw boom
    })
    await expect(failing(fakeReq(), fakeRes(200))).rejects.toBe(boom)
    expect(mockCapture).toHaveBeenCalledTimes(1)
    // `res.statusCode` ainda é o default 200 — não pode virar "sucesso" no aviso.
    expect((mockCapture.mock.calls[0][1] as { extras: Record<string, unknown> }).extras.statusCode).toBeNull()
  })
})
