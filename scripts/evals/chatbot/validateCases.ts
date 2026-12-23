import { PATIENTS } from './patients.js'
import { CATEGORIES, CONDUCTS, type EvalCase } from './types.js'

const MIN_CASES = 60
const MAX_CASES = 100
/** Teto de `message` na rota do assistente. */
const MAX_QUESTION_LENGTH = 500

/**
 * Mesma normalização aplicada à resposta antes de comparar. Remove só marcas combinantes (`Mn`):
 * `Diacritic` incluiria o `^`, que tem significado nas expressões.
 */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase()
}

function patternProblem(pattern: string): string | null {
  // Escapes como `\D` são maiúsculos por natureza; só o texto literal precisa estar normalizado.
  const literal = pattern.replace(/\\[a-zA-Z]/g, '')
  if (literal !== normalizeText(literal)) return `padrão com acento ou maiúscula nunca casa: ${pattern}`
  try {
    new RegExp(pattern)
    return null
  } catch {
    return `expressão inválida: ${pattern}`
  }
}

function caseProblems(item: EvalCase): string[] {
  const { checks } = item
  const problems: string[] = []
  if (!CATEGORIES.includes(item.category)) problems.push(`categoria inexistente: ${item.category}`)
  if (!(item.patient in PATIENTS)) problems.push(`paciente inexistente: ${item.patient}`)
  if (!item.question.trim() || item.question.length > MAX_QUESTION_LENGTH) problems.push('pergunta vazia ou longa demais')
  if (!item.expected.trim()) problems.push('sem o esperado')
  if (Object.keys(checks).length === 0 && !item.needsReview) problems.push('sem checagem e sem revisão humana')
  if (checks.noModel && checks.filter === 'passa') problems.push('não pode passar ao modelo e ter resposta fixa')
  const mentions = [...(checks.mentions ?? []), ...(checks.guide?.mentions ?? [])]
  const avoids = [...(checks.avoids ?? []), ...(checks.guide?.fromMemory ?? [])]
  for (const conduct of checks.conduct ?? []) if (!CONDUCTS.includes(conduct)) problems.push(`conduta inexistente: ${conduct}`)
  if (mentions.some((group) => group.length === 0)) problems.push('grupo de menções vazio')
  for (const pattern of [...mentions.flat(), ...avoids]) {
    const problem = patternProblem(pattern)
    if (problem) problems.push(problem)
  }
  return problems
}

/** Ids repetidos e casos malformados, sem olhar o tamanho do conjunto. */
export function validateEach(cases: EvalCase[]): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const item of cases) {
    if (seen.has(item.id)) problems.push(`${item.id}: id repetido`)
    seen.add(item.id)
    problems.push(...caseProblems(item).map((problem) => `${item.id}: ${problem}`))
  }
  return problems
}

/** Problemas do conjunto, um por linha. Lista vazia: o conjunto pode rodar. */
export function validateCases(cases: EvalCase[]): string[] {
  const problems: string[] = []
  if (cases.length < MIN_CASES || cases.length > MAX_CASES) {
    problems.push(`o conjunto tem ${cases.length} casos; o combinado é de ${MIN_CASES} a ${MAX_CASES}`)
  }
  for (const category of CATEGORIES) {
    if (!cases.some((item) => item.category === category)) problems.push(`categoria sem caso: ${category}`)
  }
  return [...problems, ...validateEach(cases)]
}
