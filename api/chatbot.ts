// api/chatbot.js — Vercel serverless function para Groq API
// SLOT: 2/12

import Groq from 'groq-sdk'
import { z } from 'zod'
import { createClient } from '@supabase/supabase-js'
import {
  CHATBOT_MAX_TOKENS,
  CHATBOT_TEMPERATURE,
  CHATBOT_TOP_P,
  CHATBOT_URGENCY_MAX_CHARS,
  CHATBOT_MAX_HISTORY,
  CHATBOT_HISTORY_MAX_CHARS,
  CHATBOT_RATE_LIMIT_MAX,
  CHATBOT_RATE_LIMIT_WINDOW,
  reasoningParams,
} from '../server/chatbot/modelConfig.js'
import { appVersionText, travelModeText, updateLineFor } from '../server/chatbot/appReleases.js'
import { readInstalledApp } from '../server/chatbot/appVersion.js'
import { guideLineFor, penText, weeklyMissedDoseLine } from '../server/chatbot/guides.js'
import { finishAnswer, withoutHtmlSpaces, withStepSetup } from '../server/chatbot/answer.js'
import { fixMedicineNames } from '../server/chatbot/medicineSpelling.js'
import { buildStaticSystemRules } from '../server/chatbot/staticRules.js'
import { readConsentedSettings, readPatientData } from '../server/chatbot/patientData.js'
import {
  buildPatientContext,
  classifyMessage,
  isUrgent,
  missedDoseText,
  resolveMissedDose,
  GUARD_TEXTS,
  type GuardVerdict,
} from '@dosiq/core'
import { getServerTimestamp } from '@dosiq/core/utils'
import { withCpuWatch } from '../server/observability/cpuWatch.js'

// Sem busca na web: a resposta se apoia só nos dados da pessoa. `GROQ_MODEL` troca o modelo sem mudar código.
const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b'

// Env Supabase (fallback VITE_ — R-090). A service role só valida o login; os dados são lidos com a
// chave anônima e o JWT de quem pergunta.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY

// Rate limit server-side por usuário — best-effort em memória (mesmo padrão de
// api/users/_handlers/beta-signup.js). Reseta em cold start / por instância;
// combinado com a auth (atribuível por usuário) já barra o abuso anônimo da quota Groq.
const RATE_MAX = CHATBOT_RATE_LIMIT_MAX
const RATE_WINDOW_MS = CHATBOT_RATE_LIMIT_WINDOW
const rateHits = new Map()

function rateLimited(key) {
  const now = Date.now()
  const entry = rateHits.get(key)
  if (!entry || now > entry.resetAt) {
    rateHits.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS })
    return false
  }
  entry.count += 1
  return entry.count > RATE_MAX
}

// Regras, dados, histórico e pergunta, nesta ordem: o cache da Groq só vale para prefixo idêntico, e
// as regras são iguais para todas as pessoas. As regras nunca vêm do cliente (AP-237).
function buildChatMessages({ history, patientContext, message }) {
  return [
    { role: 'system', content: buildStaticSystemRules() },
    { role: 'system', content: patientContext },
    ...history.slice(-CHATBOT_MAX_HISTORY).map((h) => ({
      role: h.role === 'user' ? 'user' : 'assistant',
      content: withoutHtmlSpaces(h.content).slice(0, CHATBOT_HISTORY_MAX_CHARS),
    })),
    { role: 'user', content: message },
  ]
}

// Só contagens: a conversa nunca vai para o log. Cache é o que a Groq informa em
// `prompt_tokens_details` e já está incluído em `prompt_tokens`.
function logGroqUsage(completion) {
  const promptTokens = completion.usage?.prompt_tokens || 0
  const cachedTokens = completion.usage?.prompt_tokens_details?.cached_tokens || 0
  const cacheHitRate = promptTokens > 0 ? Math.round((cachedTokens / promptTokens) * 100) : 0
  console.log(JSON.stringify({
    timestamp: getServerTimestamp(),
    service: 'chatbot-api',
    level: 'info',
    message: 'Groq response received',
    model: MODEL,
    promptTokens,
    cachedTokens,
    cacheHitRate: `${cacheHitRate}%`,
    estimatedTokenSavings: Math.round(cachedTokens * 0.5),
    completionTokens: completion.usage?.completion_tokens,
    totalTokens: completion.usage?.total_tokens,
  }))
}

function extractToken(req) {
  const authHeader = req.headers.authorization || ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  return match ? match[1] : null
}

// Cliente Supabase singleton (lazy) — evita recriar a cada request no serverless
// (overhead de CPU/conexão). Reusado entre invocações na mesma instância (Fluid).
let _supabase = null
function getSupabase() {
  if (!_supabase) {
    _supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }
  return _supabase
}

/** Cliente por requisição, com o login de quem pergunta: a RLS vale nas leituras. */
function createUserClient(token: string) {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function verifyAuth(token) {
  if (!token) return { success: false }
  try {
    const { data, error } = await getSupabase().auth.getUser(token)
    if (error || !data.user) return { success: false }
    return { success: true, userId: data.user.id }
  } catch {
    return { success: false }
  }
}

// `patientContext` ainda chega dos apps instalados e é descartado: o servidor lê os dados.
const chatbotRequestSchema = z.object({
  message: z
    .string()
    .min(1, { message: 'Mensagem obrigatória' })
    .max(500, { message: 'Mensagem muito longa (max 500 caracteres)' }),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() }))
    .optional()
    .default([]),
})

/** Resposta sem modelo. Vai como 200 para aparecer certa nos apps já instalados. */
function sendFixedAnswer(res, text: string) {
  return res.status(200).json({ response: text, blocked: true })
}

/** Dose esquecida: o registro do dia enriquece o texto, mas a orientação sai mesmo sem ele. */
async function answerMissedDose(message: string, readData: () => ReturnType<typeof readPatientData>) {
  try {
    const data = await readData()
    return [missedDoseText(resolveMissedDose(data, message)), weeklyMissedDoseLine(message, data)].filter(Boolean).join(' ')
  } catch (error) {
    console.error('[chatbot] dados indisponíveis para dose esquecida:', error?.code ?? error?.name)
    return missedDoseText(null)
  }
}

/** Caneta: o prazo é do produto cadastrado; sem os dados, sai o texto sem prazo. */
async function answerPen(message: string, readData: () => ReturnType<typeof readPatientData>) {
  try {
    return penText(message, (await readData()).medicines)
  } catch (error) {
    console.error('[chatbot] dados indisponíveis para caneta:', error?.code ?? error?.name)
    return penText(message)
  }
}

async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  // Quem relata urgência recebe resposta mesmo sem login, sem consentimento, no limite, com mensagem
  // longa demais ou com o serviço fora do ar. É texto fixo: não lê dado, não sai do país e não custa nada.
  const rawMessage = typeof req.body?.message === 'string' ? req.body.message : ''
  const urgency = classifyMessage(rawMessage.slice(0, CHATBOT_URGENCY_MAX_CHARS))
  if (isUrgent(urgency)) return sendFixedAnswer(res, GUARD_TEXTS[urgency])

  const parseResult = chatbotRequestSchema.safeParse(req.body)
  if (!parseResult.success) {
    return res.status(400).json({ error: parseResult.error.issues[0].message })
  }
  const { message, history } = parseResult.data

  const verdict: GuardVerdict | null = classifyMessage(message)

  // Auth obrigatória (Supabase JWT — R-042/AP-016)
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SUPABASE_ANON_KEY) {
    console.error('[chatbot] Supabase env não configurada')
    return res.status(500).json({ error: 'Serviço indisponível' })
  }
  const token = extractToken(req)
  const auth = await verifyAuth(token)
  if (!auth.success) {
    return res.status(401).json({ error: 'Não autorizado' })
  }

  // Envio para fora do Brasil (caixa B): antes de qualquer contato com a Groq.
  const client = createUserClient(token)
  const settings = await readConsentedSettings(client, auth.userId)
  if (!settings) {
    return res.status(403).json({ error: 'transfer_consent_required' })
  }

  if (rateLimited(auth.userId)) {
    return res.status(429).json({
      error: 'Limite de mensagens atingido. Tente novamente mais tarde.',
    })
  }

  const readData = () => readPatientData(client, auth.userId, settings)
  if (verdict === 'missedDose') return sendFixedAnswer(res, await answerMissedDose(message, readData))
  if (verdict === 'pen') return sendFixedAnswer(res, await answerPen(message, readData))
  if (verdict) return sendFixedAnswer(res, GUARD_TEXTS[verdict])

  if (!process.env.GROQ_API_KEY) {
    console.error('[chatbot] GROQ_API_KEY nao configurada')
    return res.status(500).json({ error: 'Chatbot não configurado' })
  }

  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY })

  try {
    const [patientData, installedApp] = await Promise.all([readData(), readInstalledApp(client, auth.userId)])
    const patientContext = `${buildPatientContext(patientData)}\n\n${appVersionText(installedApp)}\n${travelModeText(installedApp)}`
    const messages = buildChatMessages({ history, patientContext, message })

    const completion = await groq.chat.completions.create({
      model: MODEL,
      messages,
      max_tokens: CHATBOT_MAX_TOKENS,
      temperature: CHATBOT_TEMPERATURE,
      top_p: CHATBOT_TOP_P,
      ...reasoningParams(MODEL),
    })

    // Só a fala da pessoa vale como nome conhecido: um erro antigo do assistente não se repete.
    const said = [message, ...history.slice(-CHATBOT_MAX_HISTORY).filter((h) => h.role === 'user').map((h) => h.content)]
    const medicineNames = (patientData.medicines ?? []).map((medicine) => medicine.name ?? '')
    const content = withStepSetup(completion.choices[0]?.message?.content ?? '')
    const response = fixMedicineNames(
      finishAnswer(content, updateLineFor(message, installedApp, content), guideLineFor(message)),
      medicineNames,
      [patientContext, ...said]
    )

    logGroqUsage(completion)

    return res.status(200).json({
      response,
      model: MODEL,
      usage: completion.usage,
    })
  } catch (error) {
    console.error('[chatbot] Erro ao responder:', error.message)

    if (error.status === 429) {
      return res.status(429).json({
        error: 'Limite de requisicoes atingido. Tente novamente em alguns segundos.',
      })
    }

    return res.status(500).json({ error: 'Erro ao processar mensagem' })
  }
}

export default withCpuWatch('chatbot', handler)
