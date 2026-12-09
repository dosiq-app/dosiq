/** Troca um horário da agenda pelo proposto (insight de rotina); nada é salvo aqui. */
export function applyTimeSwap(times: string[], swap?: { from?: unknown; to?: unknown } | null): string[] {
  if (!swap || typeof swap.from !== 'string' || typeof swap.to !== 'string') return times
  if (!times.includes(swap.from) || times.includes(swap.to)) return times
  return times.map((t) => (t === swap.from ? (swap.to as string) : t)).sort()
}
