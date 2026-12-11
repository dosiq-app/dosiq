const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/

/** Troca um horário da agenda pelo proposto (insight de rotina); nada é salvo aqui. */
export function applyTimeSwap(times: string[], swap?: { from?: unknown; to?: unknown } | null): string[] {
  if (!swap || typeof swap.from !== 'string' || typeof swap.to !== 'string') return times
  if (!HHMM.test(swap.to)) return times
  if (!times.includes(swap.from) || times.includes(swap.to)) return times
  return times.map((t) => (t === swap.from ? (swap.to as string) : t)).sort()
}
