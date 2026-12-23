/**
 * Passagem local entre a rota e o provedor do modelo.
 *
 * A rota fala o protocolo da Groq com `GROQ_BASE_URL` apontando para cá. Assim o código medido é o
 * mesmo de produção e a chave verdadeira nunca entra no processo da rota.
 */
import http from 'node:http'
import type { AddressInfo } from 'node:net'

export type ProviderName = 'ensaio' | 'openrouter' | 'groq'

interface Provider {
  url: string
  keyName: string
  /** Campos que o pedido leva quando não traz os seus. */
  extraBody: Record<string, unknown>
}

export const PROVIDERS: Record<Exclude<ProviderName, 'ensaio'>, Provider> = {
  openrouter: {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    keyName: 'OPENROUTER_API_KEY',
    // Sem alternativa: outro hospedeiro roda o modelo com outra precisão e mediria outra coisa.
    extraBody: { provider: { order: ['groq'], allow_fallbacks: false } },
  },
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', keyName: 'GROQ_API_KEY', extraBody: {} },
}

export interface ModelCall {
  status: number
  finishReason: string | null
  host: string | null
  promptTokens: number
  completionTokens: number
  /** Nulo quando o provedor não informa. */
  cachedTokens: number | null
  reasoningTokens: number | null
  cost: number
  remainingRequests: number | null
  error: string | null
}

export interface ModelGateway {
  url: string
  calls: ModelCall[]
  close: () => Promise<void>
}

const TIMEOUT_MS = 60_000

const REHEARSAL_BODY = {
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Resposta de ensaio.' } }],
  usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
}

interface CompletionBody {
  provider?: string
  error?: { message?: string; code?: number | string }
  choices?: { finish_reason?: string | null; error?: { message?: string } }[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    cost?: number
    prompt_tokens_details?: { cached_tokens?: number } | null
    completion_tokens_details?: { reasoning_tokens?: number } | null
  }
}

/** Corpo que não é JSON vira erro legível, sem esconder o status que o provedor devolveu. */
export function parseCompletion(raw: string): CompletionBody {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'object' && parsed !== null) return parsed as CompletionBody
  } catch {
    // Página HTML ou texto puro: o próprio texto é a mensagem.
  }
  return { error: { message: raw.trim().slice(0, 200) || 'resposta vazia do provedor' } }
}

/** Resume a resposta do provedor. Erro dentro de um 200 também é erro. */
export function readCompletion(status: number, body: CompletionBody, remaining: string | null): ModelCall {
  const embedded = body.error?.message ?? body.choices?.[0]?.error?.message
  const missing = status === 200 && !body.choices?.length ? 'resposta sem conteúdo do provedor' : null
  const error = embedded ?? missing ?? (status === 200 ? null : `erro ${status} do provedor`)
  return {
    status: status === 200 && error ? 502 : status,
    finishReason: body.choices?.[0]?.finish_reason ?? null,
    host: body.provider ?? null,
    promptTokens: body.usage?.prompt_tokens ?? 0,
    completionTokens: body.usage?.completion_tokens ?? 0,
    cachedTokens: body.usage?.prompt_tokens_details?.cached_tokens ?? null,
    reasoningTokens: body.usage?.completion_tokens_details?.reasoning_tokens ?? null,
    cost: body.usage?.cost ?? 0,
    remainingRequests: remaining === null ? null : Number(remaining),
    error,
  }
}

async function readBody(request: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/** `transform` altera o pedido da rota antes de ele seguir ao provedor. */
export async function startModelGateway(
  name: ProviderName,
  apiKey: string,
  transform: (body: Record<string, unknown>) => Record<string, unknown> = (body) => body,
): Promise<ModelGateway> {
  const calls: ModelCall[] = []

  async function forward(body: Record<string, unknown>): Promise<{ call: ModelCall; body: CompletionBody }> {
    if (name === 'ensaio') return { call: readCompletion(200, REHEARSAL_BODY, null), body: REHEARSAL_BODY }
    const provider = PROVIDERS[name]
    const response = await fetch(provider.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ ...provider.extraBody, ...body }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const json = parseCompletion(await response.text())
    const remaining = response.headers.get('x-ratelimit-remaining-requests')
    return { call: readCompletion(response.status, json, remaining), body: json }
  }

  const server = http.createServer((request, response) => {
    readBody(request)
      .then(transform)
      .then(forward)
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        const body: CompletionBody = { error: { message } }
        return { call: readCompletion(502, body, null), body }
      })
      .then(({ call, body }) => {
        calls.push(call)
        // Sem nova tentativa do SDK: cada caso custa no máximo uma chamada.
        response.writeHead(call.status, { 'content-type': 'application/json', 'x-should-retry': 'false' })
        response.end(JSON.stringify(body))
      })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
