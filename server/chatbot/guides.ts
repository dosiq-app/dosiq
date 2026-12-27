/**
 * Guias públicos do site: endereço, tema e prazo de caneta aberta.
 *
 * O guia fala do produto e o assistente fala do registro da pessoa (ADR-147). Endereço e prazo são
 * escritos aqui, nunca pelo modelo, que já errou o domínio e o prazo. Testes comparam os prazos com o
 * texto do guia e cada endereço com a página publicada.
 */
import { normalizeText, type fetchChatbotContextData } from '@dosiq/core'

type PatientData = Awaited<ReturnType<typeof fetchChatbotContextData>>

const GUIDE_URL = 'https://dosiq.app/guia/'

export type GuideSlug =
  | 'rodizio-aplicacao'
  | 'esqueci-dose-semanal'
  | 'validade-caneta-aberta'
  | 'alarme-remedio-silencioso-iphone-android'
  | `horario-${6 | 8 | 12}-em-${6 | 8 | 12}-horas`
  | `melhor-horario-remedio-${'pressao' | 'colesterol' | 'diabetes' | 'tireoide'}`

const guideUrl = (slug: GuideSlug) => `${GUIDE_URL}${slug}`

const BEST_TIME = /\bmelhor (horario|hora|periodo)\b|\b(de manha|cedo) ou (a|de) noite\b/

/** Primeiro tema que a pergunta cita vence. */
export const GUIDE_TOPICS: { slug: GuideSlug; matches: RegExp[] }[] = [
  {
    slug: 'rodizio-aplicacao',
    matches: [/\brodizio\b|\bonde ((eu|devo|posso|e|melhor) )*(aplicar|aplico|injetar|injeto)\b|\b(local|lugar|lado|regiao|parte do corpo)\b[^.?!]*\b(aplicar|aplico|injetar|injeto|proxima (aplicacao|injecao))\b/],
  },
  {
    slug: 'alarme-remedio-silencioso-iphone-android',
    matches: [/\bsilencios[oa]\b/, /\b(alarmes?|tocar|toque|tocam?|lembretes?|avisos?|som|notificac\w*)\b/],
  },
  { slug: 'horario-6-em-6-horas', matches: [/\b(de )?(6|seis) em (6|seis)\b|\ba cada (6|seis) ?h/] },
  { slug: 'horario-8-em-8-horas', matches: [/\b(de )?(8|oito) em (8|oito)\b|\ba cada (8|oito) ?h/] },
  { slug: 'horario-12-em-12-horas', matches: [/\b(de )?(12|doze) em (12|doze)\b|\ba cada (12|doze) ?h/] },
  { slug: 'melhor-horario-remedio-pressao', matches: [BEST_TIME, /\bpressao\b|\bhipertens|\blosartana\b|\benalapril\b|\banlodipino\b|\bhidroclorotiazida\b/] },
  { slug: 'melhor-horario-remedio-colesterol', matches: [BEST_TIME, /\bcolesterol\b|\w*statina\b/] },
  { slug: 'melhor-horario-remedio-diabetes', matches: [BEST_TIME, /\bdiabet|\bmetformina\b|\bgliclazida\b/] },
  { slug: 'melhor-horario-remedio-tireoide', matches: [BEST_TIME, /\btireoid|\bhipotireoid|\blevotiroxina\b|\bpuran\b|\beuthyrox\b/] },
]

/** Linha com o link do guia do tema, ou nulo quando a pergunta não é de nenhum. */
export function guideLineFor(question: string): string | null {
  const text = normalizeText(question)
  const topic = GUIDE_TOPICS.find(({ matches }) => matches.every((pattern) => pattern.test(text)))
  return topic ? `Guia do dosiq: ${guideUrl(topic.slug)}` : null
}

const MARKDOWN_LINK = /\[([^\]]*)\]\([^)]*\)/g
const WEB_ADDRESS = /(?:https?:\/\/|www\.)[^\s)]*[^\s).,;:!?]|\b(?:[\w.+-]+@)?(?:[a-z0-9-]+\.)+(?:app|com|org|net|gov|br)\b(?:[./][^\s),;]*[^\s).,;:!?])?/gi

/** Tira endereço escrito pelo modelo. Linha que só servia para apresentar o endereço sai junto. */
export function withoutAddresses(text: string): string {
  return text
    .replace(MARKDOWN_LINK, (_link, label: string) => label)
    .split('\n')
    .flatMap((line) => {
      const clean = line.replace(WEB_ADDRESS, '')
      if (clean === line) return [line]
      const rest = clean.replace(/[ \t]{2,}/g, ' ').replace(/ +([.,;:!?])/g, '$1').trimEnd()
      return /[:\-–*•]\s*[*_.]*$/.test(rest) || !/\p{L}/u.test(rest) ? [] : [rest]
    })
    .join('\n')
}

/**
 * Prazo de bula da caneta em uso, por produto. Insulina fica de fora: o guia agrupa todas num prazo só
 * e ele varia de um produto para outro.
 */
export const PEN_DEADLINES: { products: string[]; deadline: string; text: (product: string) => string }[] = [
  {
    products: ['Mounjaro'],
    deadline: '21 dias',
    text: () => 'Pela bula, a caneta de dose única de Mounjaro fica até 21 dias fora da geladeira, abaixo de 30 °C.',
  },
  {
    products: ['Ozempic', 'Wegovy'],
    deadline: '42 dias',
    text: (product) => `Pela bula, ${product} dura 42 dias depois do primeiro uso, abaixo de 30 °C ou na geladeira.`,
  },
  {
    products: ['Saxenda', 'Victoza'],
    deadline: '1 mês',
    text: (product) => `Pela bula, ${product} dura 1 mês depois do primeiro uso, abaixo de 30 °C ou na geladeira.`,
  },
  {
    products: ['Olire', 'Lirux'],
    deadline: '4 semanas',
    text: (product) => `Pela bula, ${product} dura 4 semanas depois do primeiro uso, só na geladeira.`,
  },
]

/** Produto ou princípio ativo sem prazo próprio: citado na pergunta, impede usar o prazo do cadastro. */
const OTHER_PEN =
  /\b(insulinas?|tirzepatida|semaglutida|liraglutida|dulaglutida|trulicity|zepbound|poviztra|lantus|tresiba|toujeo|basaglar|levemir|humalog|novorapid|fiasp|apidra|emgality|humira)\b/

type ContextMedicines = NonNullable<PatientData['medicines']>

const hasWord = (text: string, word: string) => new RegExp(`\\b${normalizeText(word)}\\b`).test(text)
const productsIn = (text: string) =>
  PEN_DEADLINES.flatMap(({ products }) => products).filter((product) => hasWord(text, product))

/** O produto da pergunta, ou o da única caneta cadastrada quando a pergunta não cita nenhum. */
function penProduct(question: string, medicines: ContextMedicines): string | null {
  const text = normalizeText(question)
  const asked = productsIn(text)
  if (asked.length) return asked.length === 1 && !OTHER_PEN.test(text) ? asked[0] : null
  if (OTHER_PEN.test(text)) return null
  const pens = medicines.filter((medicine) => medicine.presentation === 'injetavel')
  const names = new Set(pens.map((medicine) => productsIn(normalizeText(medicine.name ?? ''))[0] ?? null))
  return names.size === 1 ? [...names][0] : null
}

export function penText(question: string, medicines: ContextMedicines = []): string {
  const product = penProduct(question, medicines)
  const deadline = product && PEN_DEADLINES.find(({ products }) => products.includes(product))?.text(product)
  return [
    'Eu não avalio a sua caneta.',
    ...(deadline ? [deadline] : []),
    'Confira na bula ou pergunte ao farmacêutico, porque isso muda de um produto para outro.',
    `O guia do dosiq explica: ${guideUrl('validade-caneta-aberta')}`,
  ].join(' ')
}

/** O guia de dose semanal só serve a quem perdeu uma dose de tratamento de uma vez por semana. */
export function weeklyMissedDoseLine(question: string, data: Pick<PatientData, 'medicines' | 'protocols'>): string | null {
  const text = normalizeText(question)
  const cited = (data.medicines ?? []).filter(({ name }) => {
    const word = (name ?? '').trim().split(/\s+/)[0].replace(/[^\p{L}\p{N}]/gu, '')
    return word.length > 3 && hasWord(text, word)
  })
  const active = (data.protocols ?? []).filter((protocol) => protocol.active !== false)
  const mentioned = active.filter((protocol) => cited.some(({ id }) => id === protocol.medicine_id))
  // Citou remédio sem tratamento ativo: o guia dos outros tratamentos não serve a ele.
  if (cited.length && !mentioned.length) return null
  const candidates = mentioned.length ? mentioned : active
  const isWeekly = candidates.length > 0 && candidates.every(
    ({ frequency, weekdays }) => frequency === 'semanal' && (weekdays?.length ?? 0) <= 1
  )
  return isWeekly ? `O guia do dosiq sobre dose semanal esquecida: ${guideUrl('esqueci-dose-semanal')}` : null
}
