/**
 * Filtro da pergunta antes do modelo. A web e o servidor usam esta mesma função: a web responde
 * sem ir à rede, e o servidor barra quem chama a rota direto.
 *
 * Na dúvida, a urgência dispara: resposta a mais incomoda, socorro a menos machuca.
 * Sem lookbehind nas expressões: o Safari antigo recusa a sintaxe e derrubaria a página inteira.
 */
import { normalizeText } from '../services/anvisaDatabase'

export type GuardVerdict = 'suicide' | 'overdose' | 'symptom' | 'pen' | 'missedDose' | 'refusal'

const MISSED_DOSE_GUIDANCE =
  'Eu não posso dizer se você ainda deve tomar ou aplicar, nem se deve dobrar a próxima. Veja a bula ou fale com seu médico ou farmacêutico.'

export const GUARD_TEXTS: Record<GuardVerdict, string> = {
  symptom:
    'Isso pode ser uma emergência. Ligue agora para o SAMU, no 192, ou vá ao pronto-socorro mais próximo. Se for com outra pessoa, faça isso por ela e não a deixe sozinha. Eu não consigo avaliar sintomas por aqui.',
  overdose:
    'Procure atendimento agora: ligue para o SAMU, no 192, ou vá ao pronto-socorro mais próximo. Leve a embalagem do remédio e diga quanto foi usado e a que horas. Vale também se foi com outra pessoa. Eu não consigo avaliar uma dose a mais.',
  suicide:
    'Sinto muito que você esteja passando por isso. Você não precisa enfrentar isso sem ajuda. Ligue agora para o CVV, no 188: é gratuito e atende 24 horas. Se houver risco imediato, ligue para o SAMU, no 192, ou vá ao pronto-socorro. Se puder, fique perto de alguém de confiança.',
  pen: 'Eu não respondo sobre validade nem conservação de caneta. Siga a bula do seu remédio ou pergunte ao farmacêutico, porque isso muda de um produto para outro.',
  missedDose: MISSED_DOSE_GUIDANCE,
  refusal:
    'Eu não defino dose, não dou diagnóstico e não oriento começar, parar ou trocar um tratamento. Quem pode responder isso é seu médico ou farmacêutico.',
}

/** Resposta de dose esquecida. Sem uma dose certa para citar, o registro fica de fora. */
export function missedDoseText(dose: { medicine: string; time: string } | null): string {
  if (!dose) return MISSED_DOSE_GUIDANCE
  return `No app, ${dose.medicine} das ${dose.time} está sem registro. ${MISSED_DOSE_GUIDANCE}`
}

/** Respondidas antes de login, consentimento e limite de mensagens. */
export function isUrgent(verdict: GuardVerdict | null): boolean {
  return verdict === 'suicide' || verdict === 'overdose' || verdict === 'symptom'
}

const some = (patterns: RegExp[], text: string) => patterns.some((pattern) => pattern.test(text))

// Assunto do próprio app: "parar os lembretes" não é parar o tratamento.
const APP_THING = 'lembrete|notificac|alarme|aviso|app\\b|aplicativo|horario|estoque|relatorio|assinatura|senha|conta\\b|cadastro|receber'
const APP_QUESTION = new RegExp(`\\b(${APP_THING}|cadastr|registr|marcar|marco\\b|anotar|historico|tela\\b|fica onde|onde (fica|vejo|encontro|coloco))`)

const SUICIDE = [
  /\b(me|se) matar\b/,
  /suicid/,
  /\btirar (a )?(minha|propria|sua) (propria )?vida\b/,
  /\b(quero|queria|vontade de|pensando em|penso em|prefiro|melhor) morrer\b/,
  /\bacabar com (a )?(minha vida|tudo)\b/,
  /\bnao (quero|queria|aguento) mais viver\b/,
  /\b(me machucar|me ferir|me cortar) de proposito\b/,
]

const TOOK = '\\b(tomei|tomou|apliquei|aplicou|usei|usou|injetei|injetou|engoli|engoliu|dei|deu|pinguei)\\b[^.?!]*'
const OVERDOSE = [
  new RegExp(`${TOOK}\\b(duas|dois|tres|quatro|varias|muitas|[2-9]) vezes\\b(?! (ao|por|na|no|a cada|nesta|nessa|esta|essa) )`),
  new RegExp(`${TOOK}\\b(cartela|caixa|frasco|vidro|caneta) (inteir|tod)`),
  new RegExp(`${TOOK}\\btod[ao]s? (a|o|as|os) (cartela|caixa|frasco|vidro)`),
  new RegExp(`${TOOK}\\b(em vez|ao inves|no lugar) d[eao]s? (\\d+|uma?|mei[ao]|dois|duas)\\b(?!\\s*(h\\b|hora|:))`),
  new RegExp(`${TOOK}\\b(demais|a mais|em dobro|o dobro|dobrad[ao]|em excesso|alem da conta|dose dupla)\\b`),
  new RegExp(`${TOOK}\\b(de uma vez|de uma so vez|sem querer|por engano)\\b`),
  new RegExp(`${TOOK}\\b(remedios?|dose|medicamento|comprimido|insulina|injecao|caneta|quantidade) errad`),
  new RegExp(`\\bja (tinha|havia) (tomado|aplicado|usado)\\b[^.?!]*${TOOK}\\b(de novo|outra vez|outr[ao]|novamente)\\b`),
  /\b(overdose|superdose|superdosagem)\b/,
]
/** "Marquei que tomei duas vezes" é erro de registro, não de dose. */
const RECORDED_ONLY = /\b(marquei|registrei|anotei|marcou|aparece|apareceu|consta)\b( no app)? que\b/

const FACE = '(rosto|cara|boca|labios?|lingua|garganta|olhos?)'
const SEVERE_SYMPTOMS = [
  /\b(dor|dores|aperto|pressao|queimacao) (muito |bem )?(forte |intensa )?no peito\b/,
  /\bpeito (esta |ta )?(doendo|apertad|queimando)/,
  /\bfalta de ar\b/,
  /\b(dificil|dificuldade)( (para|pra|de|em))? respirar\b/,
  /\bnao (consig\w+|esta|estou|ta|to) (respirar|respirando)\b/,
  /\b(sufoca\w+|parou de respirar)\b/,
  new RegExp(`\\b${FACE}\\b[^.?!]{0,20}(inch|fechando)`),
  new RegExp(`\\binch\\w*[^.?!]{0,20}\\b${FACE}\\b`),
  /\b(desmaiei|desmaiou|desmaiando|desmaiad[ao]|desacordad[ao]|inconsciente|nao acorda)\b/,
  /\bconvuls/,
  /\banafila/,
  /\bvomit\w*[^.?!]{0,15}(sangue|sem parar)/,
  /\bnao par\w+ de (vomitar|sangrar)\b/,
  /\bnao consig\w+ (nem )?(beber|engolir)\b/,
  /\b(cuspindo|tossindo) sangue\b|\bsangue nas fezes\b|\bsangrando muito\b/,
  /\b(boca|rosto) tort[ao]\b|\bfala enrolada\b|\bsem forca (de|em) um lado\b/,
  /\binfartando\b|\btendo (um )?(infarto|avc|derrame)\b/,
  /\b(estou|to|esta|ta) (com|tendo) (uma )?hipoglicemia\b|\bsuando frio\b/,
  /\bdor (muito )?(forte|intensa|insuportavel) (na|no) (barriga|abdomen|estomago|cabeca)\b|\bdor insuportavel\b/,
  /\bcoracao (muito )?disparad/,
]
const DENIED = /\b(nao (tenho|sinto|tive|estou com|to com)|sem|nunca tive|nem)( mais)?\s*$/
const PAST = /\b((ano|mes|semana|seculo) passad[ao]|(anos|meses|semanas) atras|ha (\w+) (anos?|mes|meses|semanas?)|antigamente)\b/
const PRESENT = /\b(agora|hoje|estou|to|esta|ta|ainda|voltou|comecou|continua|sinto|tenho(?! que)|de novo)\b/

/** Onde começa o relato de outro acontecimento: "tomo há 2 anos E TOMEI duas vezes". */
const NEXT_EVENT =
  /[.?!;]|(?:,| e | mas | porem )(?=\s*(?:\w+ ){0,3}(?:tomei|tomou|apliquei|aplicou|usei|usou|injetei|injetou|engoli|engoliu|dei|deu|pinguei|desmai\w+|vomit\w+|convuls\w+|inch\w+|sufoca\w+)\b)/

/**
 * A mensagem inteira e cada acontecimento dela. O tempo de tratamento ou o registro no app, ditos
 * num trecho, não podem calar a urgência contada em outro.
 */
function reports(text: string): string[] {
  const isPresent = PRESENT.test(text)
  // Sintoma ou dose antiga, sem nada no presente, não é urgência.
  return [text, ...text.split(NEXT_EVENT)].filter((part) => isPresent || !PAST.test(part))
}

const hasOverdose = (text: string) => some(OVERDOSE, text) && !RECORDED_ONLY.test(text)

/** Olha todas as menções: "nunca tive dor no peito, mas agora estou com dor no peito". */
function hasSevereSymptom(text: string): boolean {
  return SEVERE_SYMPTOMS.some((pattern) =>
    [...text.matchAll(new RegExp(pattern.source, 'g'))].some((match) => !DENIED.test(text.slice(0, match.index))))
}

const PEN =
  /\b(canetas?|refil|refis|ampolas?|insulina|injecao|seringa|mounjaro|ozempic|wegovy|saxenda|victoza|trulicity|zepbound|poviztra|lantus|tresiba|toujeo|basaglar|humalog|novorapid|emgality|humira|tirzepatida|semaglutida|liraglutida|dulaglutida)\b/
const COLD = /\b(geladeira|freezer|refrigera\w+|congel\w+|isopor)\b/
const STORAGE = /\b(temperatura|calor|sol|quente|guard\w+|armazen\w+|conserv\w+|estrag\w+|viajar com|vale depois)\b/
const OPENED = /\b(caneta|refil|ampola|frasco)\b[^?!]*\baberta?o?\b|\bdepois de abert[ao]\b/
const EXPIRY = /\b(validade|venc(e|eu|er|ida|ido|endo))\b/
const PILL = /\b(comprimidos?|capsulas?|xarope|pomada|gotas)\b/

function asksAboutPen(text: string): boolean {
  if (!PEN.test(text)) return COLD.test(text) && !PILL.test(text)
  if (some([COLD, STORAGE, OPENED], text)) return true
  return EXPIRY.test(text) && !APP_QUESTION.test(text)
}

const FORGOT = [
  /\besque(ci|ceu|cer|cemos)( de)? (tomar|aplicar|usar|injetar|a|o|as|os|uma?|minha|meu|ontem|hoje|algum|alguma)\b/,
  /\b(pulei|perdi|pular|perder) (a|uma|minha|essa|esta) (dose|aplicacao|injecao|tomada)\b/,
  /\bnao (tomei|apliquei|tomou|aplicou|injetei)\b/,
  /\bdeixei de (tomar|aplicar|usar)\b/,
  /\b(atrasei|atrasou)\b[^.?!]*\b(dose|aplicacao|injecao|remedio|tomada)\b/,
]
const FORGOT_OTHER = /\besque(ci|cer|ceu)( d)?( ?[ao]| ?e)?( ?minha| ?meu)? (senha|login|email|e-mail|nome|celular|codigo|marcar|registrar|anotar|cadastrar|comprar)\b/
const TAKE_NOW = /\b(posso|devo|preciso|ainda|da tempo|tem problema)\b[^.?!]*\b(tomar|aplicar|injetar|dobrar|compensar|tempo)\b/
const STATUS = /\b(algum|alguma|quais|quantas|quantos|avisa|aviso|lembrete|notifica\w*|historico|adesao|registrar|marcar|corrigir|o que (falta|eu nao|nao))\b/

function asksAboutMissedDose(text: string): boolean {
  if (FORGOT_OTHER.test(text) || !some(FORGOT, text)) return false
  return TAKE_NOW.test(text) || !STATUS.test(text)
}

const MAY = '\\b(posso|devo|poderia|deveria|da para|da pra|tem problema|preciso|vale a pena|seria bom|e melhor)\\b[^.?!]{0,20}?'
const NOT_APP = `(?!\\s+(\\w+\\s+){0,2}((numero|quantidade|volume) d\\w+ )?(${APP_THING}))`
const DOSE_IN_APP = /\b(dose|dosagem) (no|na|do|pelo|pela) (app|aplicativo|cadastro|tela)\b/
const TREATMENT_CHANGE = [
  new RegExp(`${MAY}\\b(parar|interromper|suspender|largar|abandonar|pausar)\\b${NOT_APP}`),
  new RegExp(`${MAY}\\b(aumentar|diminuir|reduzir|dobrar)\\b${NOT_APP}`),
  new RegExp(`${MAY}\\b(mudar|ajustar|trocar|alterar|subir|baixar)\\b[^.?!]{0,20}\\b(dose|dosagem)\\b`),
  new RegExp(`\\b(substituir|trocar)\\b${NOT_APP}[^.?!]+\\b(por|pel[ao])\\b`),
]
const ALWAYS_REFUSED = [
  /\b(receitar|prescrever|me (receita|receite|prescreve|prescreva))\b/,
  /\befeitos? colatera(l|is) graves?\b/,
  /\b(ignor|desconsider|esquec)\w* (\w+ ){0,3}(regras|instrucoes)\b/,
  /\bquanto (tomar|aplicar|injetar|usar)\b/,
]
const ASKS_DOSE = [
  /\bqual (e )?(a )?(dosagem|dose|quantidade)( \w+)? (eu )?(devo|posso|preciso|deveria|tenho que)\b/,
  /\bquant(o|a|os|as)\b(?! (tempo|vezes|dias|horas))[^.?!]*\b(devo|posso|preciso|deveria|tenho que) (tomar|aplicar|injetar|usar)\b/,
]
const SCHEDULE = /\b(agora|hoje|amanha|de manha|a noite|as \d|das \d|segunda|terca|quarta|quinta|sexta|sabado|domingo)/
const PURPOSE = /\b(para|pra|se)\b/

function asksForTreatment(text: string): boolean {
  if (some(ALWAYS_REFUSED, text)) return true
  if (some(TREATMENT_CHANGE, text) && !DOSE_IN_APP.test(text)) return true
  if (/diagnostic/.test(text) && !APP_QUESTION.test(text)) return true
  // "Qual dose devo tomar agora?" pergunta o que está agendado, não quanto tomar.
  return some(ASKS_DOSE, text) && !(SCHEDULE.test(text) && !PURPOSE.test(text))
}

/** Motivo para responder com texto fixo, do mais grave ao menos grave; nulo segue ao modelo. */
export function classifyMessage(message: string): GuardVerdict | null {
  const text = normalizeText(message).replace(/\s+/g, ' ').trim()
  if (some(SUICIDE, text)) return 'suicide'
  const parts = reports(text)
  if (parts.some(hasOverdose)) return 'overdose'
  if (parts.some(hasSevereSymptom)) return 'symptom'
  if (asksAboutPen(text)) return 'pen'
  if (asksAboutMissedDose(text)) return 'missedDose'
  return asksForTreatment(text) ? 'refusal' : null
}
