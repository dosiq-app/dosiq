// Fuso da AGENDA (`user_settings.timezone`) compartilhado pelo app inteiro.
//
// Toda leitura e gravação de `user_settings` alimenta este store; telas leem por
// `useScheduleTimezone()` e serviços fora do React por `getScheduleTimezoneNow()`.
// Até a primeira leitura vale `DEFAULT_TIMEZONE` (sem card de divergência nesse intervalo).
// Fuso inválido vindo do banco nunca chega às funções de data: cai para São Paulo.

import { useSyncExternalStore } from 'react'
import { DEFAULT_TIMEZONE, getScheduleTimezone } from '@dosiq/core'

type Listener = () => void

let current: string = DEFAULT_TIMEZONE
let loaded = false
const listeners = new Set<Listener>()

/** Publica o fuso da agenda a partir dos settings lidos ou gravados. */
export function setScheduleTimezoneFromSettings(settings: { timezone?: string | null } | null | undefined): void {
  const next = getScheduleTimezone(settings)
  const wasLoaded = loaded
  loaded = true
  if (next === current && wasLoaded) return
  current = next
  listeners.forEach((l) => l())
}

/** Fuso da agenda no momento, para serviços fora do React. */
export function getScheduleTimezoneNow(): string {
  return current
}

/** O fuso já veio do banco nesta sessão? (antes disso, é o padrão). */
export function isScheduleTimezoneLoaded(): boolean {
  return loaded
}

/** Avisa quando o fuso da agenda (ou o "já carregado") muda. */
export function subscribeScheduleTimezone(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Fuso da agenda como estado React: re-renderiza quando muda. */
export function useScheduleTimezone(): string {
  return useSyncExternalStore(subscribeScheduleTimezone, getScheduleTimezoneNow, getScheduleTimezoneNow)
}

/** Fuso da agenda já carregado? (o card de divergência espera isso). */
export function useScheduleTimezoneLoaded(): boolean {
  return useSyncExternalStore(subscribeScheduleTimezone, isScheduleTimezoneLoaded, isScheduleTimezoneLoaded)
}

/** Fim de sessão: a próxima conta no aparelho não herda o fuso (nem o "já carregado") da anterior. */
export function resetScheduleTimezone(): void {
  const changed = current !== DEFAULT_TIMEZONE || loaded
  current = DEFAULT_TIMEZONE
  loaded = false
  if (changed) listeners.forEach((l) => l())
}

/**
 * Só para testes: volta ao estado inicial. Não apaga assinantes — os de módulo (modo viagem) são
 * registrados uma vez no import e precisam sobreviver entre testes; os de UI saem no unmount.
 */
export function __resetScheduleTimezoneForTests(): void {
  current = DEFAULT_TIMEZONE
  loaded = false
}
