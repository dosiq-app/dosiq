/** Versão do app instalada, lida com o login de quem pergunta. */
import { compareSemver, type fetchChatbotContextData } from '@dosiq/core'
import type { AppPlatform, InstalledApp } from './appReleases.js'

const READ_TIMEOUT_MS = 4000
/** Aparelhos lidos: o mais recente pode estar sem versão gravada. */
const MAX_DEVICES = 10
/** Quem não ativou as notificações só aparece em `device_activity`. */
const DEVICE_TABLES = ['notification_devices', 'device_activity'] as const

type UserClient = Parameters<typeof fetchChatbotContextData>[0]['supabase']

export interface DeviceRow {
  platform: string | null
  app_version: string | null
  last_seen_at: string | null
}

const isPlatform = (platform: string | null): platform is AppPlatform => platform === 'ios' || platform === 'android'
const seenAt = (row: DeviceRow) => Date.parse(row.last_seen_at ?? '') || 0

/** O aparelho visto por último com versão legível; nulo quando não há nenhum. */
export function latestInstalled(rows: DeviceRow[]): InstalledApp | null {
  for (const { platform, app_version: version } of [...rows].sort((a, b) => seenAt(b) - seenAt(a))) {
    if (isPlatform(platform) && version && compareSemver(version, version) === 0) return { platform, version }
  }
  return null
}

async function readDevices(client: UserClient, table: (typeof DEVICE_TABLES)[number], userId: string): Promise<DeviceRow[]> {
  try {
    const { data, error } = await client
      .from(table)
      .select('platform, app_version, last_seen_at')
      .eq('user_id', userId)
      .order('last_seen_at', { ascending: false })
      .limit(MAX_DEVICES)
      .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
    if (error) throw error
    return data ?? []
  } catch (error) {
    const { code, name } = (error ?? {}) as { code?: string; name?: string }
    console.error('[chatbot] leitura da versão falhou:', table, code || name || 'sem_codigo')
    return []
  }
}

/** Nunca lança: sem leitura, a versão é desconhecida e a resposta segue. */
export async function readInstalledApp(client: UserClient, userId: string): Promise<InstalledApp | null> {
  const rows = await Promise.all(DEVICE_TABLES.map((table) => readDevices(client, table, userId)))
  return latestInstalled(rows.flat())
}
