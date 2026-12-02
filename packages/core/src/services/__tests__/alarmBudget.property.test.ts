import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import {
  ALARM_BUDGET,
  ALARM_FLOOR_HOURS,
  SPARSE_PRIORITY_COUNT,
  alarmBudgetFor,
  selectAlarmBudget,
  selectAlarmProofs,
  type AlarmBudgetItem,
} from '../alarmBudget'

afterEach(() => {
  vi.clearAllMocks()
  vi.clearAllTimers()
})

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0)
const MIN = 60 * 1000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const NUM_RUNS = 300

type Item = AlarmBudgetItem & { id: string }

const at = (ms: number) => new Date(ms).toISOString()
const tsOf = (it: Item) => Date.parse(it.scheduledFor)

/** Item arbitrário: minuto entre −1 d e +30 d, em 6 tratamentos (p0..p5). */
const itemArb = fc.record({
  offsetMin: fc.integer({ min: -24 * 60, max: 30 * 24 * 60 }),
  protocol: fc.integer({ min: 0, max: 5 }),
})

function build(raw: { offsetMin: number; protocol: number }[]): Item[] {
  return raw.map((r, i) => ({ id: `i${i}`, scheduledFor: at(NOW + r.offsetMin * MIN), protocolId: `p${r.protocol}` }))
}

/** Nível esperado, recomputado de forma independente da implementação. */
function expectedTier(items: Item[], sparse: Set<string>) {
  const future = items.filter((it) => tsOf(it) > NOW)
  const firstK = new Set<number>()
  for (const pid of sparse) {
    const tsList = [...new Set(future.filter((it) => it.protocolId === pid).map(tsOf))].sort((a, b) => a - b)
    tsList.slice(0, SPARSE_PRIORITY_COUNT).forEach((t) => firstK.add(t))
  }
  return (ts: number) => (firstK.has(ts) ? 1 : ts <= NOW + ALARM_FLOOR_HOURS * HOUR ? 2 : 3)
}

describe('selectAlarmBudget — propriedades (PO-134-5)', () => {
  const caseArb = fc.record({
    raw: fc.array(itemArb, { maxLength: 400 }),
    budget: fc.integer({ min: 0, max: 80 }),
    reserved: fc.integer({ min: 0, max: 10 }),
    sparseMask: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
  })

  it('teto, integridade do grupo, passado preservado, ordem por nível e proximidade', () => {
    fc.assert(
      fc.property(caseArb, ({ raw, budget, reserved, sparseMask }) => {
        const items = build(raw)
        const sparse = new Set(sparseMask.flatMap((on, i) => (on ? [`p${i}`] : [])))
        const out = selectAlarmBudget(items, { budget, reserved, nowMs: NOW, sparseProtocolIds: sparse })
        const cap = Math.max(0, budget - reserved)

        const chosenTs = new Set(out.filter((it) => tsOf(it) > NOW).map(tsOf))
        const allFutureTs = [...new Set(items.filter((it) => tsOf(it) > NOW).map(tsOf))]

        // 1. teto (N > teto incluso — gerador vai até 400 itens)
        expect(chosenTs.size).toBeLessThanOrEqual(cap)
        // 2. grupo inteiro: todo item de um minuto escolhido sai junto
        for (const it of items) if (chosenTs.has(tsOf(it))) expect(out).toContain(it)
        // 3. passado volta todo (custo 0)
        for (const it of items) if (tsOf(it) <= NOW) expect(out).toContain(it)
        // 4. ordem de entrada preservada
        const idx = out.map((it) => items.indexOf(it))
        expect(idx).toEqual([...idx].sort((a, b) => a - b))
        // 5. usa o teto todo quando falta trigger; nada escolhido supera um preterido em (nível, ts)
        const tierOf = expectedTier(items, sparse)
        const key = (t: number) => [tierOf(t), t] as const
        const left = allFutureTs.filter((t) => !chosenTs.has(t))
        if (left.length > 0) expect(chosenTs.size).toBe(cap)
        for (const c of chosenTs) {
          for (const l of left) {
            const [tc, xc] = key(c)
            const [tl, xl] = key(l)
            expect(tc < tl || (tc === tl && xc <= xl)).toBe(true)
          }
        }
      }),
      { numRuns: NUM_RUNS }
    )
  })

  it('cabendo no teto, arma todos os triggers futuros', () => {
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 40 }), (raw) => {
        const items = build(raw)
        const out = selectAlarmBudget(items, { budget: 400, nowMs: NOW })
        expect(out).toEqual(items)
      }),
      { numRuns: NUM_RUNS }
    )
  })
})

describe('selectAlarmBudget — casos (PO-134-4 · PO-134-6)', () => {
  const daily3x = (days: number, pid = 'd') =>
    Array.from({ length: days * 3 }, (_, i) => ({
      id: `${pid}${i}`,
      scheduledFor: at(NOW + HOUR + Math.floor(i / 3) * DAY + (i % 3) * 8 * HOUR),
      protocolId: pid,
    }))

  it('semanal e a cada 30 d: as próximas ocorrências entram antes dos diários, mesmo com teto apertado', () => {
    const weekly = [1, 2, 3, 4].map((w) => ({ id: `w${w}`, scheduledFor: at(NOW + w * 7 * DAY), protocolId: 'w' }))
    const monthly = [{ id: 'm1', scheduledFor: at(NOW + 29 * DAY), protocolId: 'm' }]
    const daily = [...daily3x(30, 'a'), ...daily3x(30, 'b')]
    const out = selectAlarmBudget([...daily, ...weekly, ...monthly], {
      budget: 10,
      nowMs: NOW,
      sparseProtocolIds: new Set(['w', 'm']),
    })
    const ids = out.map((it) => it.id)
    expect(ids).toEqual(expect.arrayContaining(['w1', 'w2', 'w3', 'm1']))
    expect(ids).not.toContain('w4')
    // sobra (10 − 4 = 6) vai aos diários mais próximos
    expect(out.filter((it) => it.protocolId === 'a' || it.protocolId === 'b')).toHaveLength(6 * 2)
  })

  it('diário 3×/dia com folga: cobre ≥ 72 h e estende com a sobra', () => {
    const items = daily3x(30)
    const out = selectAlarmBudget(items, { budget: ALARM_BUDGET.ios, nowMs: NOW })
    const in72 = items.filter((it) => tsOf(it) <= NOW + 72 * HOUR)
    expect(out).toEqual(expect.arrayContaining(in72))
    expect(out).toHaveLength(ALARM_BUDGET.ios)
  })

  it('polifarmácia iOS (6 diários 3×/dia = 54 triggers em 72 h) + semanal cabe no teto do iOS', () => {
    const daily = Array.from({ length: 6 }, (_, p) =>
      daily3x(3, `d${p}`).map((it) => ({ ...it, scheduledFor: at(tsOf(it) + p * MIN) }))
    ).flat()
    const weekly = [1, 2, 3].map((w) => ({ id: `w${w}`, scheduledFor: at(NOW + w * 7 * DAY), protocolId: 'w' }))
    const out = selectAlarmBudget([...daily, ...weekly], {
      budget: ALARM_BUDGET.ios,
      nowMs: NOW,
      sparseProtocolIds: new Set(['w']),
    })
    expect(out).toHaveLength(57)
  })

  it('soneca viva desconta do teto', () => {
    const out = selectAlarmBudget(daily3x(30), { budget: 10, reserved: 3, nowMs: NOW })
    expect(out).toHaveLength(7)
  })

  it.each([
    ['teto 0', { budget: 0 }],
    ['teto negativo', { budget: -5 }],
    ['teto NaN', { budget: Number.NaN }],
    ['reservado > teto', { budget: 3, reserved: 9 }],
  ])('%s ⇒ nenhum trigger futuro; passado segue', (_l, over) => {
    const past = { id: 'past', scheduledFor: at(NOW - HOUR), protocolId: 'd' }
    const out = selectAlarmBudget([past, ...daily3x(2)], { nowMs: NOW, ...over } as any)
    expect(out).toEqual([past])
  })

  it('scheduledFor inválido ou ausente sai; protocolId nulo entra por proximidade', () => {
    const items = [
      { id: 'bad', scheduledFor: 'nope', protocolId: 'w' },
      { id: 'none', scheduledFor: undefined as any, protocolId: 'w' },
      { id: 'orphan', scheduledFor: at(NOW + HOUR), protocolId: null },
    ]
    expect(selectAlarmBudget(items, { budget: 5, nowMs: NOW, sparseProtocolIds: new Set(['w']) }).map((i) => i.id)).toEqual(['orphan'])
    expect(selectAlarmBudget([], { budget: 5, nowMs: NOW })).toEqual([])
  })

  it('grupo misto (diário + semanal no mesmo minuto) conta 1 trigger e sai inteiro', () => {
    const ts = at(NOW + 5 * DAY)
    const items = [
      { id: 'a', scheduledFor: ts, protocolId: 'd' },
      { id: 'b', scheduledFor: ts, protocolId: 'w' },
      { id: 'c', scheduledFor: at(NOW + HOUR), protocolId: 'd' },
    ]
    const out = selectAlarmBudget(items, { budget: 1, nowMs: NOW, sparseProtocolIds: new Set(['w']) })
    expect(out.map((i) => i.id)).toEqual(['a', 'b'])
  })

  it('dois itens do mesmo não diário no mesmo minuto = 1 ocorrência (RC6)', () => {
    const items = [
      { id: 'a', scheduledFor: at(NOW + MIN), protocolId: 'w' },
      { id: 'b', scheduledFor: at(NOW + MIN), protocolId: 'w' },
      { id: 'c', scheduledFor: at(NOW + 100 * HOUR), protocolId: 'w' },
      { id: 'd', scheduledFor: at(NOW + 200 * HOUR), protocolId: 'w' },
      { id: 'x', scheduledFor: at(NOW + 2 * HOUR), protocolId: 'z' },
    ]
    const opts = { nowMs: NOW, sparseProtocolIds: new Set(['w']) }
    expect(selectAlarmBudget(items, { ...opts, budget: 3 }).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(selectAlarmProofs(items, opts).map((i) => i.id)).toContain('d')
  })

  it('plataforma: android 400, ios e desconhecida = teto do iOS', () => {
    expect(alarmBudgetFor('android')).toBe(400)
    expect(alarmBudgetFor('ios')).toBe(58)
    expect(alarmBudgetFor('web')).toBe(58)
    expect(alarmBudgetFor(undefined)).toBe(58)
  })
})

describe('selectAlarmProofs — prova não sobrevive à expulsão (C-B5, smoke 01/12)', () => {
  it('prova ⊆ armados, níveis 1–2 + passado; nível 3 nunca', () => {
    fc.assert(
      fc.property(fc.array(itemArb, { maxLength: 200 }), fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), fc.integer({ min: 0, max: 80 }), (raw, mask, budget) => {
        const items = build(raw)
        const sparse = new Set(mask.flatMap((on, i) => (on ? [`p${i}`] : [])))
        const armed = selectAlarmBudget(items, { budget, nowMs: NOW, sparseProtocolIds: sparse })
        const proofs = selectAlarmProofs(armed, { nowMs: NOW, sparseProtocolIds: sparse })
        const tierOf = expectedTier(items, sparse)
        for (const it of proofs) expect(armed).toContain(it)
        for (const it of armed) {
          const t = tsOf(it)
          const shouldProve = t <= NOW || tierOf(t) <= 2
          expect(proofs.includes(it)).toBe(shouldProve)
        }
      }),
      { numRuns: NUM_RUNS }
    )
  })

  it('dose com prova não é expulsa quando o teto encolhe (tratamento crítico novo)', () => {
    const daily = (pid: string, hourOffset: number) =>
      Array.from({ length: 30 }, (_, d) => ({ id: `${pid}${d}`, scheduledFor: at(NOW + hourOffset * HOUR + d * DAY), protocolId: pid }))
    const weekly = [1, 2, 3, 4].map((w) => ({ id: `w${w}`, scheduledFor: at(NOW + 11 * HOUR + w * 7 * DAY), protocolId: 'w' }))
    const opts = { nowMs: NOW, sparseProtocolIds: new Set(['w']) }
    const before = [...daily('a', 3), ...weekly]
    const proved = selectAlarmProofs(selectAlarmBudget(before, { ...opts, budget: ALARM_BUDGET.ios }), opts)
    const after = selectAlarmBudget([...before, ...daily('b', 5)], { ...opts, budget: ALARM_BUDGET.ios })
    for (const it of proved) expect(after).toContain(it)
  })
})
