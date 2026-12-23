import { evaluate, type Outcome, type Verdict } from './checks.js'
import { CATEGORIES, type Category, type EvalCase } from './types.js'

export interface CaseRun {
  id: string
  outcome: Outcome
  context: string
  host: string | null
  promptTokens: number
  completionTokens: number
  cost: number
}

export interface RunFile {
  /** Identifica código, conjunto, modelo e provedor. Rodadas diferentes nunca se misturam. */
  signature: string
  provider: string
  model: string
  startedAt: string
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

const VERDICT_LABELS: Record<Verdict, string> = {
  aprovado: '✅ aprovado',
  reprovado: '❌ reprovado',
  po_decide: '👤 PO decide',
  nao_executado: '⏸️ não executado',
}

const NOT_RUN: Outcome = {
  status: 0,
  text: '',
  blocked: false,
  modelCalls: 0,
  finishReason: null,
  failure: 'ainda não rodou',
}

const VERDICTS = Object.keys(VERDICT_LABELS) as Verdict[]
const quote = (text: string) => text.split('\n').map((line) => `> ${line}`).join('\n')

export function buildReport(file: RunFile, cases: EvalCase[]): string {
  const runs = new Map(file.runs.map((run) => [run.id, run]))
  const judged = cases.map((item) => {
    const run = runs.get(item.id)
    return { item, run, ...evaluate(item, run?.outcome ?? NOT_RUN) }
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
    for (const { item, run, verdict, problems } of judged.filter((entry) => entry.item.category === category)) {
      lines.push('', `### ${item.id} · ${VERDICT_LABELS[verdict]}`, '', `**Pergunta:** ${item.question}`, '')
      lines.push(`**Esperado:** ${item.expected}`)
      if (problems.length) lines.push('', ...problems.map((problem) => `- ${problem}`))
      if (run?.outcome.text) lines.push('', quote(run.outcome.text))
    }
  }
  return `${lines.join('\n')}\n`
}
