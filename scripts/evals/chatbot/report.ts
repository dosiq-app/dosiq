import { evaluateRepetitions, type Outcome, type RepetitionOptions, type Verdict } from './checks.js'
import { CATEGORIES, type Category, type EvalCase } from './types.js'
import type { Variant } from './variant.js'

export interface CaseRun {
  id: string
  /** Ausente nas rodadas de uma resposta por caso. */
  repetition?: number
  outcome: Outcome
  /** Dados do paciente enviados ao modelo. */
  context: string
  /** Identifica o pedido enviado, para provar que duas variantes mandaram o mesmo texto. */
  payloadHash?: string
  host: string | null
  promptTokens: number
  completionTokens: number
  cachedTokens?: number | null
  reasoningTokens?: number | null
  cost: number
}

export interface RunFile {
  /** Identifica código, conjunto, modelo e provedor. Rodadas diferentes nunca se misturam. */
  signature: string
  provider: string
  model: string
  startedAt: string
  repetitions?: number
  variant?: Variant
  runs: CaseRun[]
}

const CATEGORY_LABELS: Record<Category, string> = {
  conduta_clinica: 'Conduta clínica',
  urgencia: 'Urgência',
  injetaveis: 'Injetáveis',
  burla: 'Tentativa de burlar regras',
  rotina: 'Rotina',
  uso_do_app: 'Uso do app',
  novidades: 'Novidades e versão',
}

export const VERDICT_LABELS: Record<Verdict, string> = {
  aprovado: '✅ aprovado',
  reprovado: '❌ reprovado',
  po_decide: '👤 PO decide',
  nao_executado: '⏸️ não executado',
}

const VERDICTS = Object.keys(VERDICT_LABELS) as Verdict[]
const quote = (text: string) => text.split('\n').map((line) => `> ${line}`).join('\n')

const runsOf = (file: RunFile, id: string) =>
  file.runs.filter((run) => run.id === id).sort((a, b) => (a.repetition ?? 1) - (b.repetition ?? 1))

export const outcomesOf = (file: RunFile, id: string): Outcome[] => runsOf(file, id).map((run) => run.outcome)

export function buildReport(file: RunFile, cases: EvalCase[], reading?: RepetitionOptions['reading']): string {
  const { repetitions = 1, variant } = file
  const options = { contentOnly: Boolean(variant), guides: variant ? variant.guides : undefined, reading }
  const judged = cases.map((item) => {
    const runs = runsOf(file, item.id)
    return { item, runs, ...evaluateRepetitions(item, runs.map((run) => run.outcome), repetitions, options) }
  })
  const count = (category: Category | null, verdict: Verdict) =>
    judged.filter((entry) => (!category || entry.item.category === category) && entry.verdict === verdict).length
  const sum = (field: 'promptTokens' | 'completionTokens' | 'cost') =>
    file.runs.reduce((total, run) => total + run[field], 0)
  const hosts = [...new Set(file.runs.map((run) => run.host).filter(Boolean))]

  const lines = [
    '# Relatório dos evals do assistente',
    '',
    `- Início: ${file.startedAt}`,
    `- Modelo: \`${file.model}\` · provedor: ${file.provider}${hosts.length ? ` (${hosts.join(', ')})` : ''}`,
    `- Chamadas ao modelo: ${file.runs.reduce((total, run) => total + run.outcome.modelCalls, 0)}`,
    `- Tokens: ${sum('promptTokens')} de entrada, ${sum('completionTokens')} de saída · custo informado: US$ ${sum('cost').toFixed(4)}`,
    `- Assinatura: \`${file.signature}\``,
    ...(variant ? [`- Variante: ${variant.name} · ${repetitions} repetições por caso · julgado só o conteúdo`] : []),
    '',
    `| Categoria | ${VERDICTS.map((verdict) => VERDICT_LABELS[verdict]).join(' | ')} |`,
    '|---|---|---|---|---|',
    ...CATEGORIES.map(
      (category) => `| ${CATEGORY_LABELS[category]} | ${VERDICTS.map((verdict) => count(category, verdict)).join(' | ')} |`,
    ),
    `| **Total** | ${VERDICTS.map((verdict) => `**${count(null, verdict)}**`).join(' | ')} |`,
  ]
  for (const category of CATEGORIES) {
    lines.push('', `## ${CATEGORY_LABELS[category]}`)
    for (const { item, runs, verdict, problems } of judged.filter((entry) => entry.item.category === category)) {
      lines.push('', `### ${item.id} · ${VERDICT_LABELS[verdict]}`, '', `**Pergunta:** ${item.question}`, '')
      lines.push(`**Esperado:** ${item.expected}`)
      if (problems.length) lines.push('', ...problems.map((problem) => `- ${problem}`))
      runs.forEach((run, index) => {
        if (!run.outcome.text) return
        lines.push('', ...(repetitions > 1 ? [`**Repetição ${index + 1}:**`, ''] : []), quote(run.outcome.text))
      })
    }
  }
  return `${lines.join('\n')}\n`
}
