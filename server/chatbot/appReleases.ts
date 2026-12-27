/**
 * Versão publicada em cada loja e novidades de cada versão, em linguagem de quem usa o app.
 *
 * Mudam a cada lançamento (checklist em `docs/standards/CHANGELOG_AND_RELEASES.md`). Um teste reprova
 * versão do app sem novidade escrita e constante diferente do que o `RELEASES.md` diz publicado.
 */
import { compareSemver, normalizeText } from '@dosiq/core'
import { TRAVEL_MODE } from './appMap.js'

export type AppPlatform = 'ios' | 'android'

/** Atualizar quando a loja publica, nunca no corte: anunciar antes manda a pessoa buscar o que não existe. */
export const PUBLISHED_VERSIONS: Record<AppPlatform, string> = { ios: '0.36.0', android: '0.36.0' }

/** Da mais nova para a mais antiga. */
export const RELEASE_NOTES: { version: string; text: string }[] = [
  {
    version: '0.36',
    text: 'em outro fuso, a tela Hoje avisa. No modo viagem, mostra os horários no relógio do lugar; os lembretes seguem o horário de casa. Quem mudou de cidade toca em Me mudei. No Histórico de Doses, Tomei ou Pulei em dose sem registro. Gráfico novo de pressão e glicemia.',
  },
  {
    version: '0.35',
    text: 'a tela Hoje mostra a dose da vez, a última aplicação e a etapa. O app avisa se o cadastro não bate com a caixa. O Estoque mostra o dia de comprar de novo.',
  },
]

const STORES: Record<AppPlatform, { device: string; store: string }> = {
  ios: { device: 'iPhone', store: 'App Store' },
  android: { device: 'Android', store: 'Google Play' },
}

const isUpTo = (version: string, limit: string) => (compareSemver(version, limit) ?? 1) <= 0

/** Só o que já saiu em alguma loja: novidade escrita no corte não vaza antes da publicação. */
const releasedNotes = (published: Record<AppPlatform, string>) =>
  RELEASE_NOTES.filter(({ version }) => Object.values(published).some((limit) => isUpTo(version, limit)))

export const releaseNotesText = (published = PUBLISHED_VERSIONS): string =>
  ['NOVIDADES', ...releasedNotes(published).map(({ version, text }) => `- ${version}: ${text}`)].join('\n')

const joined = (items: string[], last: string) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1)}` : items[0]

function newestInStores({ ios, android }: Record<AppPlatform, string>): string {
  if (ios === android) return `A mais recente nas lojas é a ${ios}.`
  return `A mais recente é a ${ios} na App Store e a ${android} na Google Play.`
}

export interface InstalledApp {
  platform: AppPlatform
  version: string
}

/** Situação da versão já concluída, para o modelo não comparar números. */
export function appVersionText(installed: InstalledApp | null, published = PUBLISHED_VERSIONS): string {
  if (!installed) return `VERSÃO DO APP: não se sabe qual está instalada. ${newestInStores(published)}`
  const { platform, version } = installed
  const { device, store } = STORES[platform]
  const latest = published[platform]
  const notes = releasedNotes(published).map((note) => note.version).reverse()
  const missing = notes.filter((note) => !isUpTo(note, version) && isUpTo(note, latest))
  const unpublished = notes.filter((note) => !isUpTo(note, version) && !isUpTo(note, latest))
  const order = compareSemver(version, latest)
  const parts = [`VERSÃO DO APP: instalada ${version} (${device}).`]
  if (order === -1) parts.push(`A ${latest} já está na ${store}: há atualização.`)
  else if (order === 0) parts.push(`É a mais recente na ${store}.`)
  else parts.push('Não há atualização pendente.')
  if (missing.length) parts.push(`Ainda não tem as novidades da ${joined(missing, 'nem da')}.`)
  if (unpublished.length) parts.push(`A ${joined(unpublished, 'e a')} ainda não chegou à ${store}.`)
  return parts.join(' ')
}

/** O caminho só vai para quem já tem o recurso; quem não tem recebe desde qual versão ele existe. */
export function travelModeText(installed: InstalledApp | null): string {
  const { since, text } = TRAVEL_MODE
  const effect = 'Só muda a hora mostrada na tela Hoje; os lembretes seguem o horário de casa.'
  if (!installed) return `MODO VIAGEM: existe desde a ${since}; não se sabe se a versão instalada tem. Se tiver: ${text} ${effect}`
  if (isUpTo(since, installed.version)) return `MODO VIAGEM: ${text} ${effect}`
  return `MODO VIAGEM: existe desde a ${since}; a versão instalada ainda não tem. ${effect}`
}

const VERSION_TOPICS: RegExp[][] = [
  [/\bmodo (de )?viagem\b|\bfuso\b/],
  [
    /\bvers(ao|oes)\b|\batualiz\w*|\bnovidades?\b|\b(tem|ha|traz) de novo\b|\bmudou n[oa]s? /,
    /\b(app|aplicativo|dosiq)\b|\bultimas? vers|\bversao (nova|atual|instalada)\b/,
  ],
]

/** Aviso de atualização escrito pelo servidor: o modelo tem o dado e às vezes o omite. */
export function updateLineFor(
  question: string,
  installed: InstalledApp | null,
  answer: string,
  published = PUBLISHED_VERSIONS,
): string | null {
  if (!installed) return null
  const { platform, version } = installed
  const latest = published[platform]
  if (compareSemver(version, latest) !== -1) return null
  const text = normalizeText(question)
  if (!VERSION_TOPICS.some((patterns) => patterns.every((pattern) => pattern.test(text)))) return null
  // Citar a versão nova só como título não avisa ninguém: o aviso está dado quando a loja aparece.
  const { store } = STORES[platform]
  // O modelo usa espaço especial em nome composto.
  const said = answer.replace(/\s+/g, ' ')
  if (said.includes(version) && said.includes(store)) return null
  return `Seu app está na versão ${version}. A ${latest} já está na ${store}.`
}
