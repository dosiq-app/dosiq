// Edição só pergunta "já tomou hoje?" quando a AGENDA mudou (dose sozinha não muda o horário de hoje).
const SCHEDULE_FIELDS = ['time_schedule', 'frequency', 'interval_days', 'weekdays', 'start_date'] as const

function norm(v: unknown): string {
  if (Array.isArray(v)) return JSON.stringify([...v].map(String).sort())
  return v === undefined || v === null || v === '' ? '' : String(v)
}

export function scheduleChanged(previous: Record<string, unknown> | null | undefined, next: Record<string, unknown> | null | undefined): boolean {
  if (!previous || !next) return false
  return SCHEDULE_FIELDS.some((f) => f in next && norm(previous[f]) !== norm(next[f]))
}
