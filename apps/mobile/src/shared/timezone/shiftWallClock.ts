import { formatLocalDate, getStartOfDayISO, getUserTime, parseISO } from '@dosiq/core'

export interface WallClock {
  date: string
  time: string
}

/**
 * Data + hora de parede num fuso → a mesma hora vista em outro fuso (ex.: dose às 07:45 da agenda
 * de casa, exibida no fuso da viagem). Mesmo fuso ou entrada inválida: devolve a entrada.
 */
export function shiftWallClock(at: WallClock, fromTz: string, toTz: string): WallClock {
  if (fromTz === toTz) return at
  const m = /^(\d{1,2}):(\d{2})$/.exec(at.time)
  if (!m) return at
  const instant = parseISO(getStartOfDayISO(at.date, fromTz))
  if (Number.isNaN(instant.getTime())) return at
  instant.setTime(instant.getTime() + (Number(m[1]) * 60 + Number(m[2])) * 60_000)
  const local = getUserTime(instant, toTz)
  return {
    date: formatLocalDate(local),
    time: `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}`,
  }
}
