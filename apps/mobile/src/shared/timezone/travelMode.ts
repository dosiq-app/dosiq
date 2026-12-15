// Modo viagem: escolha LOCAL (por aparelho e por usuário) de ver os horários no fuso da viagem.
// Só muda a EXIBIÇÃO: o fuso da agenda (banco) continua o de casa, e é nele que doses são geradas,
// horários de tratamento são lidos e o servidor envia lembretes. Um horário digitado durante a
// viagem segue sendo horário de casa.
//
// Vale só enquanto o fuso da agenda for o de casa gravado: qualquer troca real da agenda
// (Configurações, "Me mudei", outro aparelho) apaga a escolha.

import { useSyncExternalStore } from 'react'
import { isValidIanaTimezone } from '@dosiq/core'
import { nativeStorageAdapter } from '@platform/storage/nativeStorageAdapter'
import { getScheduleTimezoneNow, isScheduleTimezoneLoaded, subscribeScheduleTimezone } from './scheduleTimezone'

export interface TravelMode {
  homeTz: string
  travelTz: string
  /** Fuso do aparelho ao ligar o modo. Enquanto o aparelho seguir nele, a escolha é consciente: sem card. */
  startedOnTz?: string
}

export const travelModeKey = (userId: string) => `dosiq:tz-travel:${userId}`

type Listener = () => void

let ownerId: string | null = null
let mode: TravelMode | null = null
// Cada escrita avança a versão: uma leitura do aparelho iniciada antes não sobrescreve a escolha nova.
let version = 0
const listeners = new Set<Listener>()

function emit(): void {
  listeners.forEach((l) => l())
}

/** Conteúdo gravado → modo válido, ou null (ausente, corrompido, fusos inválidos ou iguais). */
export function parseTravelMode(raw: string | null | undefined): TravelMode | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw)
    if (!v || typeof v !== 'object') return null
    const { homeTz, travelTz, startedOnTz } = v as Record<string, unknown>
    if (typeof homeTz !== 'string' || typeof travelTz !== 'string') return null
    if (!isValidIanaTimezone(homeTz) || !isValidIanaTimezone(travelTz) || homeTz === travelTz) return null
    const started = typeof startedOnTz === 'string' && isValidIanaTimezone(startedOnTz) ? { startedOnTz } : {}
    return { homeTz, travelTz, ...started }
  } catch {
    return null
  }
}

function persist(userId: string, next: TravelMode | null): void {
  const key = travelModeKey(userId)
  const op = next ? nativeStorageAdapter.setItem(key, JSON.stringify(next)) : nativeStorageAdapter.removeItem(key)
  Promise.resolve(op).catch(() => {})
}

/** Lê a lembrança do usuário logado (chamar quando o userId fica conhecido). */
export async function loadTravelMode(userId: string): Promise<void> {
  ownerId = userId
  const startedAt = ++version
  let raw: string | null = null
  try {
    raw = await nativeStorageAdapter.getItem(travelModeKey(userId))
  } catch {
    raw = null
  }
  if (ownerId !== userId || version !== startedAt) return
  const loadedMode = parseTravelMode(raw)
  // Viagem gravada para outra casa (a agenda mudou em outro aparelho): acabou, não reativa depois.
  if (loadedMode && isScheduleTimezoneLoaded() && getScheduleTimezoneNow() !== loadedMode.homeTz) {
    setTravelMode(userId, null)
    return
  }
  mode = loadedMode
  emit()
}

/** Liga (viagem) ou desliga (volta para casa, mudança) a exibição no fuso da viagem. */
export function setTravelMode(userId: string, next: TravelMode | null): void {
  ownerId = userId
  version += 1
  mode = next && next.homeTz !== next.travelTz ? next : null
  persist(userId, mode)
  emit()
}

/** Fim de sessão: esquece em memória (a chave gravada sai no wipe local da saída, por ser dado de localização). */
export function resetTravelMode(): void {
  version += 1
  const changed = mode !== null || ownerId !== null
  ownerId = null
  mode = null
  if (changed) emit()
}

/** Modo viagem em vigor: só quando a agenda segue no fuso de casa gravado. */
export function getActiveTravelMode(): TravelMode | null {
  if (!mode || !isScheduleTimezoneLoaded()) return null
  return getScheduleTimezoneNow() === mode.homeTz ? mode : null
}

/** Fuso exibido para uma agenda conhecida (ex.: settings recém-lidos, antes de chegarem ao store). */
export function displayTimezoneFor(scheduleTz: string): string {
  return mode && mode.homeTz === scheduleTz ? mode.travelTz : scheduleTz
}

/** Fuso em que os horários são EXIBIDOS: o da viagem em vigor, senão o da agenda. */
export function getDisplayTimezoneNow(): string {
  return getActiveTravelMode()?.travelTz ?? getScheduleTimezoneNow()
}

// A agenda mudou de verdade (saiu do fuso de casa): a viagem acabou.
subscribeScheduleTimezone(() => {
  if (!mode || !ownerId || !isScheduleTimezoneLoaded()) return
  if (getScheduleTimezoneNow() !== mode.homeTz) setTravelMode(ownerId, null)
})

function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  const unsubSchedule = subscribeScheduleTimezone(listener)
  return () => {
    listeners.delete(listener)
    unsubSchedule()
  }
}

export function useTravelMode(): TravelMode | null {
  return useSyncExternalStore(subscribe, getActiveTravelMode, getActiveTravelMode)
}

/** Fuso de exibição como estado React (Hoje, widget, alarme, chips). */
export function useDisplayTimezone(): string {
  return useSyncExternalStore(subscribe, getDisplayTimezoneNow, getDisplayTimezoneNow)
}

/** Só para testes. */
export function __resetTravelModeForTests(): void {
  version = 0
  ownerId = null
  mode = null
  listeners.clear()
}
