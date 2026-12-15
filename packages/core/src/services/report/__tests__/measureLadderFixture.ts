// Escada de 2 etapas com PA, glicemia e peso (spec 122). Instantes com offset -03 explícito (AP-270).
import type { ReportBiomarkerRow, ReportInputs, ReportTitrationStepRow } from '../reportTypes'
import { dd, fixture, proto } from './reportFixture'

export const step = (over: Partial<ReportTitrationStepRow> & { id: string; position: number }): ReportTitrationStepRow => ({
  titration_id: 't1',
  medicine_id: 'm_moun',
  protocol_id: 'p_moun',
  dose: 2.5,
  intake_unit: 'mg',
  duration_days: 14,
  status: 'completed',
  started_at: null,
  ended_at: null,
  ...over,
})

let seq = 0
export const bio = (type: string, at: string, value: number, value_secondary: number | null = null, context: string | null = null): ReportBiomarkerRow => ({
  id: `b${seq++}`,
  type,
  value,
  value_secondary,
  unit: null,
  measured_at: at,
  context,
})

export const READINGS = [
  bio('pressao_arterial', '2026-09-02T08:00:00-03:00', 150, 95),
  bio('pressao_arterial', '2026-09-03T08:00:00-03:00', 146, 92),
  bio('pressao_arterial', '2026-09-20T08:00:00-03:00', 132, 84),
  bio('pressao_arterial', '2026-09-21T08:00:00-03:00', 128, 80),
  bio('glicemia', '2026-09-02T07:00:00-03:00', 98, null, 'jejum'),
  bio('glicemia', '2026-09-21T13:00:00-03:00', 160, null, 'pos_refeicao'),
  bio('peso', '2026-09-02T07:00:00-03:00', 90),
  bio('peso', '2026-09-21T07:00:00-03:00', 88),
]

/** Escada de 2 etapas (01–15/09 e 15/09 em diante) no p_moun (semanal + injetável ⇒ legado = peso). */
export function scenario(tracked: string | null | undefined, over: Partial<ReportInputs> = {}): ReportInputs {
  const base = fixture()
  const protocols = base.protocols.map((p) =>
    p.id === 'p_moun' ? proto({ ...p, ...(tracked === undefined ? {} : { tracked_measure: tracked }) }) : p
  )
  return fixture({
    window: { from: '2026-09-01', to: '2026-09-30', days: 30 },
    protocols,
    titrationSteps: [
      step({ id: 's1', position: 1, started_at: '2026-09-01T09:00:00-03:00', ended_at: '2026-09-15T09:00:00-03:00' }),
      step({ id: 's2', position: 2, dose: 5, status: 'current', started_at: '2026-09-15T09:00:00-03:00', duration_days: null }),
    ],
    doseDays: [
      ...base.doseDays.filter((r) => r.protocol_id !== 'p_moun'),
      dd('p_moun', 'm_moun', '2026-09-08', '09:00', { taken_count: 1 }),
      dd('p_moun', 'm_moun', '2026-09-22', '09:00', { taken_count: 1 }),
    ],
    biomarkers: READINGS,
    ...over,
  })
}

