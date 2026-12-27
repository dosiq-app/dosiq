// O mapa do app que o assistente usa vive no servidor e repete rotas e rótulos como texto. Este teste
// é o elo: renomear ou mover uma tela sem atualizar `server/chatbot/appMap.ts` quebra aqui, e não numa
// resposta que manda a pessoa para um caminho que não existe.

import fs from 'fs'
import path from 'path'
import { APP_MAP, TRAVEL_MODE } from '../../../../../server/chatbot/appMap'
import { ROUTES } from '../routes'

const SRC = path.resolve(__dirname, '../..')
const read = (file: string) => fs.readFileSync(path.join(SRC, file), 'utf8')

/** Tela em que cada rótulo aparece. Rótulo novo no mapa exige a tela correspondente aqui. */
const LABEL_SOURCE: Record<string, string> = {
  Tomar: 'features/dashboard/components/DoseTimelineCard.tsx',
  'Registrar dose': 'features/dashboard/screens/TodayScreen.tsx',
  'Registrar medida': 'features/dashboard/screens/TodayScreen.tsx',
  Tomei: 'features/history/components/DoseActionSheet.tsx',
  Pulei: 'features/history/components/DoseActionSheet.tsx',
  'Criar novo tratamento': 'features/treatments/screens/TreatmentsScreen.tsx',
  Editar: 'features/treatments/screens/ProtocolDetailScreen.tsx',
  'Tratamento ativo': 'features/treatments/screens/ProtocolDetailScreen.tsx',
  'Alarme crítico': 'features/treatments/components/CriticalAlarmCard.tsx',
  'Mais opções': 'features/treatments/components/ProtocolFormBody.tsx',
  'Evolução do tratamento': 'features/treatments/components/ProtocolFormBody.tsx',
  'Iniciar etapa': 'features/treatments/components/EvolutionManualNextBanner.tsx',
  'Histórico de Doses': 'features/profile/screens/ProfileScreen.tsx',
  'Histórico de Medidas': 'features/profile/screens/ProfileScreen.tsx',
  'Relatório em PDF': 'features/profile/screens/ProfileScreen.tsx',
  Notificações: 'features/profile/screens/ProfileScreen.tsx',
  Configurações: 'features/profile/screens/ProfileScreen.tsx',
  'Privacidade e dados': 'features/profile/screens/ProfileScreen.tsx',
  'Relatar problema ou sugestão': 'features/profile/screens/ProfileScreen.tsx',
  Telegram: 'features/profile/screens/NotificationPreferencesScreen.tsx',
  'Não me incomode': 'features/profile/screens/NotificationPreferencesScreen.tsx',
  'Registrar compra': 'features/stock/screens/StockScreen.tsx',
  'Controle de estoque': 'features/profile/screens/SettingsScreen.tsx',
  'Usar o fuso daqui': 'features/dashboard/components/TimezoneMismatchCard.tsx',
  'Estou aqui só de viagem': 'features/profile/components/TzIntentSheet.tsx',
  'Fuso horário': 'features/profile/screens/SettingsScreen.tsx',
  'Alterar senha': 'features/profile/screens/SettingsScreen.tsx',
  'Exportar dados': 'features/profile/screens/PrivacyDataScreen.tsx',
  'Excluir conta definitivamente': 'features/profile/screens/PrivacyDataScreen.tsx',
}

// Comentário não é tela: rótulo citado só nele não conta.
const visible = (file: string) =>
  read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '').toLowerCase()

const NAVIGATORS = ['RootTabs', 'Navigation', 'TreatmentsStack', 'StockStack', 'ProfileStack']
  .map((name) => read(`navigation/${name}.tsx`))
  .join('\n')
const ENTRIES = [...APP_MAP, TRAVEL_MODE]
const TABS = ['Hoje', 'Tratamentos', 'Estoque', 'Perfil']

describe('mapa do assistente × app', () => {
  it.each([...new Set(ENTRIES.flatMap((entry) => entry.screens))])('a rota %s existe e está registrada', (screen) => {
    const key = Object.entries(ROUTES).find(([, value]) => value === screen)?.[0]
    expect(key).toBeDefined()
    expect(NAVIGATORS).toContain(`name={ROUTES.${key}}`)
  })

  it.each([...new Set(ENTRIES.flatMap((entry) => entry.labels))])('o rótulo "%s" está na tela', (label) => {
    expect(LABEL_SOURCE[label]).toBeDefined()
    expect(visible(LABEL_SOURCE[label])).toContain(label.toLowerCase())
  })

  it.each(ENTRIES.map((entry) => [entry.text, entry]))('%s só cita aba ou rótulo conferido', (text, entry) => {
    const steps = [...(text as string).matchAll(/›\s*([A-ZÀ-Ú][^›.,;(]*)/g)].map((match) => match[1].trim())
    const known = [...TABS, ...(entry as (typeof APP_MAP)[number]).labels]
    for (const step of steps) expect(known.some((label) => step.startsWith(label))).toBe(true)
  })
})
