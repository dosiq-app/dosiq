// Linha que distingue tratamentos do mesmo remédio no seletor "Acompanhar": o nome do
// tratamento quando ele diz algo além do remédio; senão o 1º horário. Remédio sem repetição ⇒ null.

import { normalizeText } from '@dosiq/core'

export function trackPickerDetail(protocol: any, all: ReadonlyArray<any>): string | null {
  const medicineId = protocol?.medicine_id
  if (!medicineId || all.filter((p) => p?.medicine_id === medicineId).length < 2) return null
  const name = String(protocol?.name ?? '').trim()
  const medicineName = String(protocol?.medicine?.name ?? '').trim()
  if (name && normalizeText(name) !== normalizeText(medicineName)) return name
  const times = Array.isArray(protocol?.time_schedule) ? [...protocol.time_schedule].filter(Boolean).sort() : []
  return times.length ? `às ${times.join(', ')}` : null
}
