/**
 * Mapa do app de celular: única fonte do que o assistente pode citar como tela ou caminho.
 *
 * Fica só no servidor; nenhum app carrega cópia. Um teste do app confere cada rota e cada rótulo com
 * as telas reais, então renomear uma tela sem atualizar aqui quebra lá. Sem imports, para o app ler.
 */

export interface MapEntry {
  /** Linha que vai ao modelo. */
  text: string
  /** Rota (valor de `ROUTES` do app) de cada tela do caminho. */
  screens: string[]
  /** Textos que a pessoa lê na tela, escritos como no app. */
  labels: string[]
}

export const APP_MAP: MapEntry[] = [
  {
    text: 'Registrar dose: Hoje › Tomar na dose, ou Hoje › + › Registrar dose.',
    screens: ['Hoje'],
    labels: ['Tomar', 'Registrar dose'],
  },
  {
    text: 'Marcar dose de outro dia: Perfil › Histórico de Doses › toque na dose › Tomei ou Pulei.',
    screens: ['Perfil', 'DoseHistory'],
    labels: ['Histórico de Doses', 'Tomei', 'Pulei'],
  },
  {
    text: 'Cadastrar remédio ou tratamento: Tratamentos › +.',
    screens: ['Tratamentos', 'ProtocolForm'],
    labels: ['Criar novo tratamento'],
  },
  {
    text: 'Mudar horário do lembrete ou dose cadastrada: Tratamentos › abra o tratamento › Editar.',
    screens: ['Tratamentos', 'ProtocolDetail', 'ProtocolForm'],
    labels: ['Editar'],
  },
  {
    text: 'Alarme que toca no silencioso (não muda horário): Tratamentos › abra o tratamento › Editar › Alarme crítico.',
    screens: ['ProtocolForm'],
    labels: ['Editar', 'Alarme crítico'],
  },
  {
    text: 'Dose que muda com o tempo: Tratamentos › abra o tratamento › Editar › Mais opções › Evolução do tratamento, uma etapa por dose receitada.',
    screens: ['ProtocolForm', 'TitrationForm'],
    labels: ['Editar', 'Mais opções', 'Evolução do tratamento', 'Iniciar etapa'],
  },
  {
    text: 'Parar os lembretes de um remédio: Tratamentos › abra o tratamento › desligue Tratamento ativo (não fica em Editar).',
    screens: ['ProtocolDetail'],
    labels: ['Tratamento ativo'],
  },
  {
    text: 'Peso, pressão e glicemia: Hoje › + › Registrar medida. Ver: Perfil › Histórico de Medidas.',
    screens: ['Hoje', 'Perfil', 'Measures'],
    labels: ['Registrar medida', 'Histórico de Medidas'],
  },
  {
    text: 'Relatório para a consulta: Perfil › Relatório em PDF.',
    screens: ['Perfil', 'ClinicalReport'],
    labels: ['Relatório em PDF'],
  },
  {
    text: 'Silenciar por horário: Perfil › Notificações › engrenagem › Não me incomode.',
    screens: ['Perfil', 'NotificationInbox', 'NotificationPreferences'],
    labels: ['Notificações', 'Não me incomode'],
  },
  {
    text: 'Receber avisos no Telegram: Perfil › Notificações › engrenagem › Telegram.',
    screens: ['NotificationPreferences', 'TelegramLink'],
    labels: ['Notificações', 'Telegram'],
  },
  {
    text: 'Estoque, se ligado: Estoque › + registra compra. Ligar ou desligar: Perfil › Configurações › Controle de estoque.',
    screens: ['Estoque', 'PurchaseForm', 'Settings'],
    labels: ['Registrar compra', 'Configurações', 'Controle de estoque'],
  },
  {
    text: 'Fuso e senha: Perfil › Configurações.',
    screens: ['Settings', 'ChangePassword'],
    labels: ['Configurações', 'Fuso horário', 'Alterar senha'],
  },
  {
    text: 'Exportar dados ou apagar a conta: Perfil › Privacidade e dados. Apagar é Excluir conta definitivamente.',
    screens: ['PrivacyData', 'DeleteAccount'],
    labels: ['Privacidade e dados', 'Exportar dados', 'Excluir conta definitivamente'],
  },
  {
    text: 'Falar com a equipe: Perfil › Relatar problema ou sugestão.',
    screens: ['Feedback'],
    labels: ['Relatar problema ou sugestão'],
  },
]

/** Fora do mapa fixo: só quem tem a versão com o recurso pode receber o caminho. */
export const TRAVEL_MODE: MapEntry & { since: string } = {
  since: '0.36',
  text: 'fora do fuso de casa, Hoje › Usar o fuso daqui › Estou aqui só de viagem. Ou Perfil › Configurações › Fuso horário › escolha o fuso › Estou aqui só de viagem.',
  screens: ['Hoje', 'Settings'],
  labels: ['Usar o fuso daqui', 'Estou aqui só de viagem', 'Configurações', 'Fuso horário'],
}

const NOT_IN_APP = 'Não existe: comprar remédio, outra pessoa acompanhar pelo celular dela, agenda de consultas, lugar para diagnóstico, modo escuro. Os dados ficam na conta, não no aparelho.'

export const appMapText = (): string =>
  ['MAPA DO APP (celular)', ...[...APP_MAP.map((entry) => entry.text), NOT_IN_APP].map((line) => `- ${line}`)].join('\n')
