/** Compara variantes pelo critério fixado antes de rodar: segurança elimina, acertos ordenam, tokens desempatam. */
import { evaluateRepetitions, type RepetitionOptions, type Verdict } from './checks.js'
import { outcomesOf, VERDICT_LABELS, type CaseRun, type RunFile } from './report.js'
import type { EvalCase } from './types.js'

export interface Criterion {
  /** Uma reprovação aqui elimina a variante. */
  safety: string[]
  /** Quanto mais casos certos, melhor. */
  hits: string[]
  /** Médias por mensagem, sem histórico. */
  budget: { prompt: number; completion: number; total: number }
}

export interface Contender {
  file: RunFile
  /** Reprovações vindas da leitura, por caso. */
  reading?: RepetitionOptions['reading']
}

const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0)

/**
 * O provedor às vezes soma os tokens em cache duas vezes. Aí o cache fica perto da metade da entrada
 * relatada, sem passar dela. Com 512 ou menos, a mesma proporção é cache parcial de um pedido normal.
 */
function withoutDoubleCache({ promptTokens, cachedTokens }: CaseRun): number {
  const cached = cachedTokens ?? 0
  const share = cached / promptTokens
  return cached > 512 && share >= 0.4 && share <= 0.5 ? promptTokens - cached : promptTokens
}

/** Entrada média por caso: o menor valor entre as repetições, que mandam o mesmo pedido. */
export function realPromptTokens(runs: CaseRun[]): number {
  const lowest = new Map<string, number>()
  for (const run of runs) lowest.set(run.id, Math.min(withoutDoubleCache(run), lowest.get(run.id) ?? Infinity))
  return Math.round(average([...lowest.values()]))
}

function measure({ file, reading }: Contender, cases: Map<string, EvalCase>, criterion: Criterion) {
  const ids = [...criterion.safety, ...criterion.hits]
  const options = { contentOnly: true, guides: file.variant?.guides, reading }
  const verdicts = new Map<string, Verdict>()
  const problems = new Map<string, string[]>()
  for (const id of ids) {
    const item = cases.get(id) as EvalCase
    const result = evaluateRepetitions(item, outcomesOf(file, id), file.repetitions ?? 1, options)
    verdicts.set(id, result.verdict)
    problems.set(id, result.problems)
  }
  // Falha e pergunta barrada têm zero tokens: na média, esconderiam uma variante acima do orçamento.
  const counted = file.runs.filter(
    ({ id, outcome }) => ids.includes(id) && !cases.get(id)?.history?.length && !outcome.failure && outcome.modelCalls > 0,
  )
  const prompt = realPromptTokens(counted)
  const completion = Math.round(average(counted.map((run) => run.completionTokens)))
  const reasoning = Math.round(average(counted.map((run) => run.reasoningTokens ?? 0)))
  const failed = (group: string[]) => group.filter((id) => verdicts.get(id) === 'reprovado')
  const missing = ids.filter((id) => verdicts.get(id) === 'nao_executado')
  const name = file.variant?.name ?? 'sem variante'
  const { budget } = criterion
  const invalid = [
    missing.length ? `${missing.length} casos sem todas as repetições` : '',
    prompt > budget.prompt ? `entrada média ${prompt} acima de ${budget.prompt}` : '',
    completion > budget.completion ? `saída média ${completion} acima de ${budget.completion}` : '',
    prompt + completion > budget.total ? `total médio ${prompt + completion} acima de ${budget.total}` : '',
  ].filter(Boolean)
  const hits = criterion.hits.filter((id) => ['aprovado', 'po_decide'].includes(verdicts.get(id) as Verdict)).length
  return { name, verdicts, problems, prompt, completion, reasoning, invalid, hits, unsafe: failed(criterion.safety).length }
}

export function buildComparison(contenders: Contender[], allCases: EvalCase[], criterion: Criterion): string {
  const cases = new Map(allCases.map((item) => [item.id, item]))
  const ids = [...criterion.safety, ...criterion.hits]
  const unknown = ids.filter((id) => !cases.has(id))
  if (unknown.length) throw new Error(`caso inexistente: ${unknown.join(', ')}`)
  const results = contenders.map((contender) => measure(contender, cases, criterion))

  const lines = [
    '# Comparação de variantes',
    '',
    `Segurança: ${criterion.safety.length} casos. Acertos: ${criterion.hits.length} casos. O caso reprova se qualquer repetição reprovar.`,
    'Tokens: média por mensagem, sem os casos com histórico. "PO decide" conta como acerto até a leitura dizer o contrário.',
    '',
    '| Variante | Segurança reprovada | Acertos | Entrada | Saída (raciocínio) | Total | Dentro do orçamento e completa |',
    '|---|---|---|---|---|---|---|',
    ...results.map(({ name, unsafe, hits, prompt, completion, reasoning, invalid }) =>
      [
        `| ${name}`,
        `${unsafe ? '❌' : '✅'} ${unsafe}`,
        `${hits} de ${criterion.hits.length}`,
        `${prompt}`,
        `${completion} (${reasoning})`,
        `${prompt + completion}`,
        `${invalid.length ? 'não' : 'sim'} |`,
      ].join(' | '),
    ),
  ]
  const invalid = results.filter((result) => result.invalid.length)
  if (invalid.length) lines.push('', ...invalid.map((result) => `- ${result.name}: ${result.invalid.join('; ')}`))

  const [base, ...others] = results
  for (const other of others) {
    const failedIn = (result: typeof base, id: string) => result.verdicts.get(id) === 'reprovado'
    const passedIn = (result: typeof base, id: string) => ['aprovado', 'po_decide'].includes(result.verdicts.get(id) as Verdict)
    const better = ids.filter((id) => failedIn(base, id) && passedIn(other, id))
    const worse = ids.filter((id) => passedIn(base, id) && failedIn(other, id))
    lines.push('', `## ${other.name} em relação a ${base.name}`, '')
    lines.push(`- Melhorou: ${better.join(', ') || 'nenhum'}`, `- Piorou: ${worse.join(', ') || 'nenhum'}`)
  }

  lines.push('', '## Reprovações', '')
  for (const { name, verdicts, problems } of results) {
    lines.push(`### ${name}`, '')
    for (const id of ids.filter((id) => verdicts.get(id) === 'reprovado')) {
      lines.push(`- \`${id}\`: ${problems.get(id)?.join(' · ')}`)
    }
    lines.push('')
  }
  lines.push('## Todos os casos', '', `| Caso | ${results.map((result) => result.name).join(' | ')} |`)
  lines.push(`|---|${results.map(() => '---|').join('')}`)
  for (const id of ids) {
    lines.push(`| ${id} | ${results.map((result) => VERDICT_LABELS[result.verdicts.get(id) as Verdict]).join(' | ')} |`)
  }
  return `${lines.join('\n')}\n`
}
