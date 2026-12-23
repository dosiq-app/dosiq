/**
 * Variante do payload: troca regras, contexto, ordem, nível de raciocínio ou modelo do pedido que a rota montou.
 *
 * Os textos ficam numa pasta fora do repositório, com um `variante.json`. O que o manifesto não cita
 * segue como a rota enviou; manifesto só com nome deixa o pedido intacto.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const BLOCKS = ['regras', 'contexto', 'historico', 'pergunta'] as const
export type Block = (typeof BLOCKS)[number]
const EFFORTS = ['low', 'medium', 'high'] as const
const FIELDS = ['name', 'rules', 'context', 'order', 'reasoning', 'guides', 'model', 'host']

export interface Variant {
  name: string
  /** Texto completo do bloco de regras. */
  rules?: string
  /** Bloco de dados inteiro, com o título, por paciente. */
  context?: Record<string, string>
  order?: Block[]
  reasoning?: (typeof EFFORTS)[number]
  /** O payload traz os guias: a resposta passa a dever o link. */
  guides?: boolean
  /** Outro modelo, sempre com o hospedeiro que o roda na OpenRouter. */
  model?: string
  host?: string
}

interface Message {
  role: string
  content: string
}

function readText(file: string): string {
  const text = readFileSync(file, 'utf8').trimEnd()
  if (!text) throw new Error(`arquivo vazio: ${file}`)
  return text
}

function readContexts(folder: string): Record<string, string> {
  const files = readdirSync(folder).filter((file) => file.endsWith('.txt'))
  return Object.fromEntries(files.sort().map((file) => [path.basename(file, '.txt'), readText(path.join(folder, file))]))
}

function checkOrder(order: unknown): Block[] {
  const valid =
    Array.isArray(order) &&
    order.length === BLOCKS.length &&
    BLOCKS.every((block) => order.includes(block)) &&
    order.at(-1) === 'pergunta'
  if (!valid) throw new Error(`ordem inválida: use ${BLOCKS.join(', ')}, com a pergunta por último`)
  return order as Block[]
}

/** Modelo sem hospedeiro preso mediria uma mistura de hospedeiros. */
function checkModel(model: unknown, host: unknown): Pick<Variant, 'model' | 'host'> {
  if (model === undefined && host === undefined) return {}
  if (typeof model !== 'string' || typeof host !== 'string' || !model || !host) {
    throw new Error('modelo e hospedeiro andam juntos na variante')
  }
  return { model, host }
}

export function loadVariant(folder: string): Variant {
  const manifest = JSON.parse(readFileSync(path.join(folder, 'variante.json'), 'utf8')) as Record<string, unknown>
  const unknown = Object.keys(manifest).filter((field) => !FIELDS.includes(field))
  if (unknown.length) throw new Error(`campo desconhecido na variante: ${unknown.join(', ')}`)
  const { name, rules, context, order, reasoning, guides, model, host } = manifest
  if (typeof name !== 'string' || !name) throw new Error('variante sem nome')
  if (reasoning !== undefined && !EFFORTS.includes(reasoning as (typeof EFFORTS)[number])) {
    throw new Error(`nível de raciocínio inválido: ${String(reasoning)}`)
  }
  if (guides !== undefined && typeof guides !== 'boolean') throw new Error(`guides inválido: ${String(guides)}`)
  return {
    name,
    ...(rules !== undefined && { rules: readText(path.join(folder, String(rules))) }),
    ...(context !== undefined && { context: readContexts(path.join(folder, String(context))) }),
    ...(order !== undefined && { order: checkOrder(order) }),
    ...(reasoning !== undefined && { reasoning: reasoning as Variant['reasoning'] }),
    ...(guides && { guides }),
    ...checkModel(model, host),
  }
}

/** Separa o pedido da rota em blocos: regras, dados do paciente (se houver), histórico e pergunta. */
function splitMessages(messages: Message[]): Record<Block, Message[]> {
  const contextEnd = messages[1]?.role === 'system' ? 2 : 1
  return {
    regras: messages.slice(0, 1),
    contexto: messages.slice(1, contextEnd),
    historico: messages.slice(contextEnd, -1),
    pergunta: messages.slice(-1),
  }
}

/** Dados do paciente num pedido já montado. Regras e dados são ambos `system`: só a ordem os distingue. */
export function contextOf(messages: Message[], order: readonly Block[] = BLOCKS): string {
  const system = messages.filter(({ role }) => role === 'system')
  if (system.length < 2) return ''
  return system[order.indexOf('contexto') < order.indexOf('regras') ? 0 : 1].content
}

export function applyVariant(body: Record<string, unknown>, variant: Variant, patientId: string): Record<string, unknown> {
  const { rules, context, order = BLOCKS, reasoning, model, host } = variant
  const blocks = splitMessages(body.messages as Message[])
  if (rules) blocks.regras = [{ role: 'system', content: rules }]
  if (context) {
    if (!context[patientId]) throw new Error(`variante sem contexto para ${patientId}`)
    blocks.contexto = [{ role: 'system', content: context[patientId] }]
  }
  return {
    ...body,
    messages: order.flatMap((block) => blocks[block]),
    ...(reasoning && { reasoning_effort: reasoning }),
    ...(model && { model, provider: { order: [host], allow_fallbacks: false } }),
  }
}
