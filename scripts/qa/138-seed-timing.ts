// Spec 138 — seed do insight de horário (H) no dosiq-qa, pelo MESMO caminho do app:
// update_dose_log_atomic (editar horário da tomada) e register_dose_atomic (registrar dose).
// Uso: set -a; . apps/web/.env.qa; set +a; npx tsx scripts/qa/138-seed-timing.ts
import { supabase } from '../../server/services/supabase.js';

const QA_REF = 'ikcvwxyohmntncanclze';
if (!String(process.env.VITE_SUPABASE_URL).includes(QA_REF)) throw new Error('recusado: não é o dosiq-qa');

const USER = '9b7b6261-fa2f-4294-ab6e-a7d3543be32d';
const PROTOCOL = '57f8a12f-4e2b-4022-9bb6-e0f5b38c7f04';
const MEDICINE = '833db412-7140-4005-866a-86e01343a586';
// ~08:45 para dose das 08:00: dentro da tolerância do tratamento (120 min), deslocamento realista.
const SHIFT_MIN = 45;
const at = (iso: string) => new Date(Date.parse(iso) + SHIFT_MIN * 60000).toISOString();

// Fase 2: as 15 tomadas (12 originais + 3 registradas na fase 1) — só o horário muda.
const TAKEN: Array<[string, string]> = [['1f623379-e686-4797-a182-25354884042e','2026-11-20T11:00:00Z'],['1799f2c7-aa91-4847-a98e-fa1e190d174b','2026-11-21T11:00:00Z'],['f2e2539f-7584-48ae-841a-bf8ba76491cb','2026-11-22T11:00:00Z'],['6ace54b3-de96-43b6-ae97-faf6256af28e','2026-11-23T11:00:00Z'],['3d96fd96-3a02-43e4-bf2e-bfb4bf12929b','2026-11-19T11:00:00Z'],['3758cec6-a088-4632-b20f-0aeeb74e7c00','2026-11-18T11:00:00Z'],['119eb32c-45bc-466f-b191-c8845391dc06','2026-11-17T11:00:00Z'],['2bbc633a-0625-4d43-84b9-42d05184a2fb','2026-11-15T11:00:00Z'],['23e40898-958a-4550-b08f-910b96faee73','2026-12-01T11:00:00Z'],['b58bf3a9-3f48-48b7-840c-25fc05284987','2026-11-30T11:00:00Z'],['a50d584d-4d18-4e6a-ba77-3a8f20815c85','2026-12-10T11:00:00Z'],['f39a8c1d-410b-48f1-8ddf-2b13f5af8d5d','2026-12-03T11:00:00Z'],['e4417521-488f-4b8f-9052-bc6afc3b3954','2026-11-29T11:00:00Z'],['a73ec187-ccd5-4b56-b697-adaef10045ba','2026-12-04T11:00:00Z'],['5a72ef29-1bf3-46f2-9164-2d224ff84362','2026-11-28T11:00:00Z']];
// Fase 1 (já aplicada): 3 sem registro registradas pelo register_dose_atomic (11-29, 12-03, 12-04).
const MISSED: Array<[string, string]> = [];

for (const [logId, sched] of TAKEN) {
  const { error } = await supabase.rpc('update_dose_log_atomic', {
    p_user_id: USER, p_log_id: logId, p_protocol_id: null, p_medicine_id: null, p_taken_at: at(sched),
    p_quantity_taken: null, p_notes: null, p_injection_site: null,
    p_has_protocol: false, p_has_notes: false, p_has_injection_site: false,
  } as never);
  console.log('update', logId, at(sched), error ? `ERRO ${error.message}` : 'ok');
}
for (const [instanceId, sched] of MISSED) {
  const { error } = await supabase.rpc('register_dose_atomic', {
    p_user_id: USER, p_protocol_id: PROTOCOL, p_medicine_id: MEDICINE, p_taken_at: at(sched),
    p_quantity_taken: 1, p_notes: null, p_dose_instance_id: instanceId, p_strict_anchor: true, p_injection_site: null,
  } as never);
  console.log('register', instanceId, at(sched), error ? `ERRO ${error.message}` : 'ok');
}
