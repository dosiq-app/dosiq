/**
 * Supabase de mentira em 127.0.0.1, só com o que o assistente consulta.
 *
 * Tabela, filtro ou embed desconhecido responde erro: devolver lista vazia faria o assistente
 * parecer sem dados e o caso mediria a ferramenta, não o assistente.
 */
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Patient } from './types.js'

type AnyRow = Record<string, unknown>

const CONTROL_PARAMS = new Set(['select', 'order', 'limit', 'offset'])

interface Embed {
  table: string
  local: string
  foreign: string
  many: boolean
}
const TO_MEDICINE: Embed = { table: 'medicines', local: 'medicine_id', foreign: 'id', many: false }

/** Relações que os selects do assistente embutem: `alias` → tabela e colunas de ligação. */
const EMBEDS: Record<string, Record<string, Embed>> = {
  medicines: { stock: { table: 'stock', local: 'id', foreign: 'medicine_id', many: true } },
  protocols: {
    treatment_plan: { table: 'treatment_plans', local: 'treatment_plan_id', foreign: 'id', many: false },
    last_log: { table: 'medicine_logs', local: 'id', foreign: 'protocol_id', many: true },
  },
  medicine_logs: { medicine: TO_MEDICINE },
  titration_steps: { medicine: TO_MEDICINE },
  dose_instances: { medicine: TO_MEDICINE },
}

function comparable(value: unknown): string | number {
  if (typeof value === 'number') return value
  const text = String(value)
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text)
  const instant = /^\d{4}-\d{2}-\d{2}T/.test(text) ? Date.parse(text) : NaN
  return Number.isNaN(instant) ? text : instant
}

/** Nulo é o maior valor, como no Postgres: último em ordem crescente, primeiro em decrescente. */
function compare(a: unknown, b: unknown): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null)
  const left = comparable(a)
  const right = comparable(b)
  return left < right ? -1 : left > right ? 1 : 0
}

function matches(row: AnyRow, column: string, expression: string): boolean {
  if (!(column in row)) throw new Error(`coluna desconhecida: ${column}`)
  const dot = expression.indexOf('.')
  const operator = expression.slice(0, dot)
  const operand = expression.slice(dot + 1)
  const value = row[column]
  if (operator === 'is' && operand === 'null') return value === null
  if (operator === 'eq') return value !== null && String(value) === operand
  if (operator === 'in') return operand.slice(1, -1).split(',').map((item) => item.replace(/^"|"$/g, '')).includes(String(value))
  if (value === null) return false
  if (operator === 'gte') return compare(value, operand) >= 0
  if (operator === 'gt') return compare(value, operand) > 0
  if (operator === 'lte') return compare(value, operand) <= 0
  if (operator === 'lt') return compare(value, operand) < 0
  throw new Error(`filtro desconhecido: ${column}=${expression}`)
}

function sortRows(rows: AnyRow[], order: string): AnyRow[] {
  const keys = order.split(',').map((part) => {
    const [column, direction = 'asc'] = part.split('.')
    return { column, sign: direction === 'desc' ? -1 : 1 }
  })
  return [...rows].sort((a, b) => {
    for (const { column, sign } of keys) {
      const result = compare(a[column], b[column])
      if (result !== 0) return result * sign
    }
    return 0
  })
}

/** Embeds de primeiro nível pedidos no select: alias usado na resposta → select de dentro. */
function embedSelects(select: string): Map<string, string> {
  const embeds = new Map<string, string>()
  let depth = 0
  let alias = ''
  let token = ''
  for (const char of select.replace(/\s/g, '')) {
    if (char === '(' && depth++ === 0) {
      alias = token.split(':')[0]
      token = ''
    } else if (char === ')' && --depth === 0) {
      embeds.set(alias, token)
      token = ''
    } else if (char === ',' && depth === 0) token = ''
    else token += char
  }
  return embeds
}

/** Parâmetros de um embed (`last_log.limit`, `stock.quantity`) sem o prefixo do alias. */
function embedParams(params: URLSearchParams, alias: string, select: string): URLSearchParams {
  const inner = new URLSearchParams({ select })
  for (const [key, value] of params) if (key.startsWith(`${alias}.`)) inner.append(key.slice(alias.length + 1), value)
  return inner
}

function queryRows(tables: Record<string, AnyRow[]>, table: string, source: AnyRow[], params: URLSearchParams) {
  const embeds = embedSelects(params.get('select') ?? '*')
  let rows = source
  for (const [column, expression] of params) {
    if (CONTROL_PARAMS.has(column) || embeds.has(column.split('.')[0])) continue
    rows = rows.filter((row) => matches(row, column, expression))
  }
  const total = rows.length
  const order = params.get('order')
  if (order) rows = sortRows(rows, order)
  const offset = Number(params.get('offset') ?? 0)
  const limit = params.has('limit') ? Number(params.get('limit')) : rows.length
  rows = rows.slice(offset, offset + limit).map((row) => {
    const result = { ...row }
    for (const [alias, select] of embeds) {
      const embed = EMBEDS[table]?.[alias]
      if (!embed) throw new Error(`embed desconhecido: ${table}.${alias}`)
      const linked = tables[embed.table].filter((item) => item[embed.foreign] === row[embed.local])
      const related = queryRows(tables, embed.table, linked, embedParams(params, alias, select)).rows
      result[alias] = embed.many ? related : (related[0] ?? null)
    }
    return result
  })
  return { rows, total }
}

/** Executa uma consulta no estilo PostgREST sobre as linhas do paciente. */
export function runQuery(patient: Patient, table: string, params: URLSearchParams): { rows: AnyRow[]; total: number } {
  const tables = patient.rows as unknown as Record<string, AnyRow[]>
  if (!(table in tables)) throw new Error(`tabela desconhecida: ${table}`)
  return queryRows(tables, table, tables[table], params)
}

export interface FakeSupabase {
  url: string
  /** Falhas de consulta: qualquer item aqui invalida a rodada. */
  errors: string[]
  close: () => Promise<void>
}

/** `resolvePatient` recebe o id do usuário da requisição e devolve o paciente correspondente. */
export async function startFakeSupabase(resolvePatient: (userId: string) => Patient | undefined): Promise<FakeSupabase> {
  const errors: string[] = []
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    response.setHeader('content-type', 'application/json')
    const fail = (message: string) => {
      errors.push(`${request.method} ${url.pathname}: ${message}`)
      response.statusCode = 400
      response.end(JSON.stringify({ message, code: 'EVAL', details: null, hint: null }))
    }
    try {
      if (url.pathname === '/auth/v1/user') {
        const id = (request.headers.authorization ?? '').replace(/^Bearer /, '')
        response.end(JSON.stringify({ id, aud: 'authenticated', email: 'ficticio@example.test' }))
        return
      }
      const table = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1]
      if (!table || (request.method !== 'GET' && request.method !== 'HEAD')) return fail('rota desconhecida')
      const userId = url.searchParams.get('user_id')?.replace(/^eq\./, '')
      if (!userId) return fail('consulta sem filtro por user_id')
      const patient = resolvePatient(userId)
      if (!patient) return fail('usuário desconhecido')
      url.searchParams.set('user_id', `eq.${patient.userId}`)
      const { rows, total } = runQuery(patient, table, url.searchParams)
      response.setHeader('content-range', total ? `0-${Math.max(rows.length - 1, 0)}/${total}` : '*/0')
      if (request.method === 'HEAD') {
        response.end()
        return
      }
      if (request.headers.accept?.includes('vnd.pgrst.object')) {
        if (rows.length !== 1) return fail(`esperava 1 linha, veio ${rows.length}`)
        response.end(JSON.stringify(rows[0]))
        return
      }
      response.end(JSON.stringify(rows))
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    errors,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
