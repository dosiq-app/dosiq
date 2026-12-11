// Spec 138 — disparo forçado de relatório no dosiq-qa, com "agora" falso.
//
// Roda o MESMO builder e o MESMO dispatcher do cron (push real + notification_log ⇒ Avisos),
// sem esperar o 09:00 local. Pula a outbox e o dedup: cada execução envia. Só QA (CON-044).
//
// Uso:
//   set -a; . apps/web/.env.qa; set +a
//   npx tsx scripts/qa/138-force-report.ts --email eu@dosiq.app --kind daily   --now 2026-12-11T09:00:00-03:00
//   npx tsx scripts/qa/138-force-report.ts --email eu@dosiq.app --kind weekly  --now 2026-12-13T09:00:00-03:00
//   npx tsx scripts/qa/138-force-report.ts --email eu@dosiq.app --kind monthly --now 2027-01-01T09:00:00-03:00
//   --dry  ⇒ só imprime o payload, não envia.

import { Expo } from 'expo-server-sdk';
import { supabase } from '../../server/services/supabase.js';
import {
  buildDailyAdherenceData,
  buildWeeklyAdherenceData,
  buildMonthlyReportData,
} from '../../server/bot/_adherenceHelpers.js';
import { createCronDispatcher } from '../../api/_shared/cronDispatcher.js';

const QA_REF = 'ikcvwxyohmntncanclze';
if (!String(process.env.VITE_SUPABASE_URL).includes(QA_REF)) {
  throw new Error(`recusado: VITE_SUPABASE_URL não é o dosiq-qa (${QA_REF})`);
}

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const email = arg('email');
const kindArg = arg('kind');
const nowArg = arg('now');
const dry = process.argv.includes('--dry');
if (!email || !kindArg || !nowArg) throw new Error('uso: --email <e> --kind daily|weekly|monthly --now <ISO>');

const now = new Date(nowArg).getTime();
if (Number.isNaN(now)) throw new Error(`--now inválido: ${nowArg}`);

const KINDS = {
  daily: { kind: 'adherence_report', build: buildDailyAdherenceData },
  weekly: { kind: 'weekly_adherence', build: buildWeeklyAdherenceData },
  monthly: { kind: 'monthly_report', build: buildMonthlyReportData },
} as const;
const entry = KINDS[kindArg as keyof typeof KINDS];
if (!entry) throw new Error(`--kind inválido: ${kindArg}`);

const { data: users, error: usersError } = await supabase.auth.admin.listUsers({ perPage: 1000 });
if (usersError) throw usersError;
const user = users.users.find((u) => u.email === email);
if (!user) throw new Error(`usuário não encontrado no QA: ${email}`);

const { data: settings, error: settingsError } = await supabase
  .from('user_settings')
  .select('user_id, timezone, display_name')
  .eq('user_id', user.id)
  .single();
if (settingsError) throw settingsError;

const data = await entry.build(user.id, settings.display_name, settings.timezone, now);
console.log(JSON.stringify({ kind: entry.kind, now: new Date(now).toISOString(), tz: settings.timezone, data }, null, 2));
if (!data) {
  console.log('builder devolveu null ⇒ nada a enviar (sem gatilho nos dados do período).');
  process.exit(0);
}
if (dry) process.exit(0);

// Telegram neutralizado no QA: o canal falha fechado, o push e o log seguem.
const bot = {
  async sendMessage() {
    return { success: false, error: { code: 'QA_NO_TELEGRAM', message: 'Telegram desligado no QA', retryable: false } };
  },
};
const dispatcher = createCronDispatcher({ supabase, expoClient: new Expo(), bot, label: 'QaForceReport' });
const result = await dispatcher.dispatch({
  userId: user.id,
  kind: entry.kind,
  data,
  context: { correlationId: `qa-force-${kindArg}-${Date.now()}`, jobType: `qa_force_${kindArg}` },
});
console.log(JSON.stringify(result, null, 2));
