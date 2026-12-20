#!/usr/bin/env bash
set -euo pipefail

DB_URL="${1:-${QA_DB_URL:-}}"

if [[ -z "$DB_URL" ]]; then
  ENV_FILE="${ENV_FILE:-.env.local}"
  if [[ ! -f "$ENV_FILE" ]]; then
    echo "Error: ENV_FILE '$ENV_FILE' not found and QA_DB_URL not provided." >&2
    exit 1
  fi

  exec node --input-type=module - "$ENV_FILE" <<'NODE'
import fs from 'node:fs'
import crypto from 'node:crypto'

const envPath = process.argv[2]
const raw = fs.readFileSync(envPath, 'utf8')
const env = {}
for (const line of raw.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
  if (!m) continue
  let val = m[2].trim()
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1)
  }
  env[m[1]] = val
}

const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || ''
const anonKey = env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || ''
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || ''

if (!supabaseUrl || !anonKey || !serviceKey) {
  console.error('Error: SUPABASE_URL, anon key, or SUPABASE_SERVICE_ROLE_KEY missing in', envPath)
  process.exit(1)
}

// CON-044: nunca executar contra produção
if (supabaseUrl.includes('kwqjtdsqkkbebfiaxubb') || !supabaseUrl.includes('ikcvwxyohmntncanclze')) {
  console.error('ABORT: refusing to run outside dosiq-qa (ikcvwxyohmntncanclze) per CON-044.')
  process.exit(1)
}

const rand = crypto.randomBytes(4).toString('hex')
const email = `conc-146-${rand}@dosiq.test`
const password = `Conc146!${crypto.randomBytes(8).toString('hex')}`

async function jsonReq(url, opts) {
  const res = await fetch(url, opts)
  const text = await res.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: res.status, body }
}

let uid = null
try {
  // 1. Criar usuário sintético confirmado no QA
  const created = await jsonReq(`${supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password, email_confirm: true }),
  })
  if (created.status < 200 || created.status >= 300 || !created.body?.id) {
    throw new Error(`create user failed (${created.status}): ${JSON.stringify(created.body)}`)
  }
  uid = created.body.id

  // 2. Login para obter JWT authenticated real
  const login = await jsonReq(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  })
  if (login.status !== 200 || !login.body?.access_token) {
    throw new Error(`login failed (${login.status}): ${JSON.stringify(login.body)}`)
  }
  const jwt = login.body.access_token

  // 3. Disparar N=10 chamadas simultâneas de consent_grant
  const N = 10
  const calls = Array.from({ length: N }, async (_, idx) => {
    const startedAt = Date.now()
    const r = await jsonReq(`${supabaseUrl}/rest/v1/rpc/consent_grant`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${jwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_consent_type: 'health_data', p_platform: 'web' }),
    })
    const finishedAt = Date.now()
    return { idx, status: r.status, id: r.body, startedAt, finishedAt }
  })

  const results = await Promise.all(calls)
  const minStart = Math.min(...results.map((r) => r.startedAt))
  const maxStart = Math.max(...results.map((r) => r.startedAt))
  const minFinish = Math.min(...results.map((r) => r.finishedAt))
  const badStatus = results.filter((r) => r.status !== 200)
  const missingIds = results.filter((r) => typeof r.id !== 'string' || r.id.length === 0)
  const distinctIds = [...new Set(results.map((r) => r.id))]

  // 4. R-295 curl como authenticated
  const authSel = await jsonReq(
    `${supabaseUrl}/rest/v1/consent_log?select=id,consent_type,action,policy_version,platform,created_at&consent_type=eq.health_data`,
    {
      method: 'GET',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${jwt}`,
      },
    },
  )

  // 5. Conferência via service_role
  const srvSel = await jsonReq(
    `${supabaseUrl}/rest/v1/consent_log?select=id,user_id,consent_type,action,policy_version,created_at&user_id=eq.${uid}&consent_type=eq.health_data`,
    {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    },
  )

  const authRows = Array.isArray(authSel.body) ? authSel.body : []
  const srvRows = Array.isArray(srvSel.body) ? srvSel.body : []

  console.log(`uid=${uid}`)
  console.log(`requests=${N - badStatus.length}/${N} HTTP 200`)
  console.log(`missing_ids=${missingIds.length}`)
  console.log(`distinct_ids=${distinctIds.length} (${distinctIds.join(',')})`)
  console.log(`launch_span_ms=${maxStart - minStart}`)
  console.log(`first_finish_after_last_launch_ms=${minFinish - maxStart}`)
  console.log(`consent_log_rows=${srvRows.length}`)
  console.log(`r295_auth_select=${authSel.status} (${authRows.length} row)`)

  const ok =
    badStatus.length === 0 &&
    missingIds.length === 0 &&
    distinctIds.length === 1 &&
    authSel.status === 200 &&
    authRows.length === 1 &&
    authRows[0].id === distinctIds[0] &&
    srvSel.status === 200 &&
    srvRows.length === 1 &&
    srvRows[0].id === distinctIds[0]

  if (!ok) {
    console.error('FAIL: concurrency assertions failed', { badStatus, distinctIds, authSel, srvSel })
    process.exitCode = 1
  }
} finally {
  if (uid) {
    const delRpc = await jsonReq(`${supabaseUrl}/rest/v1/rpc/delete_user_account_by_id`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_user_id: uid }),
    })
    if (delRpc.status >= 200 && delRpc.status < 300) {
      console.log('cleanup=ok')
    } else {
      const delAuth = await jsonReq(`${supabaseUrl}/auth/v1/admin/users/${uid}`, {
        method: 'DELETE',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      })
      console.log(`cleanup=fallback(${delAuth.status})`)
      if (delAuth.status < 200 || delAuth.status >= 300) process.exitCode = 1
    }
  }
}
NODE
fi

# CON-044: nunca executar contra o banco de produção
if [[ "$DB_URL" == *"kwqjtdsqkkbebfiaxubb"* ]]; then
  echo "ABORT: refusing to run against production database (CON-044)." >&2
  exit 1
fi

command -v psql >/dev/null 2>&1 || {
  echo "Error: psql is required but not found in PATH." >&2
  exit 1
}

UID_TEST=""
OUT1=""
OUT2=""

cleanup() {
  rm -f "${OUT1:-}" "${OUT2:-}"
  if [[ -n "${UID_TEST:-}" ]]; then
    psql "$DB_URL" -X -q -c "
      DO \$\$
      BEGIN
        IF EXISTS (SELECT 1 FROM auth.users WHERE id = '${UID_TEST}'::uuid) THEN
          PERFORM set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true);
          PERFORM public.delete_user_account_by_id('${UID_TEST}'::uuid);
        END IF;
      END \$\$;
    " >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

UID_TEST=$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq -c "SELECT gen_random_uuid();" | tr -d '[:space:]')
if [[ ! "$UID_TEST" =~ ^[0-9a-fA-F-]{36}$ ]]; then
  echo "Error: failed to generate valid test UUID (got: '$UID_TEST')." >&2
  exit 1
fi

EMAIL="conc-146-${UID_TEST}@dosiq.test"

psql "$DB_URL" -X -v ON_ERROR_STOP=1 -q -c "
  INSERT INTO auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  VALUES (
    '${UID_TEST}'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated',
    'authenticated',
    '${EMAIL}',
    now(),
    now()
  );
"

OUT1=$(mktemp)
OUT2=$(mktemp)

psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq >"$OUT1" <<SQL &
BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"${UID_TEST}","role":"authenticated"}', true) \g /dev/null
SET LOCAL ROLE authenticated;
SELECT public.consent_grant('health_data', 'web');
SELECT pg_catalog.pg_sleep(2) \g /dev/null
COMMIT;
SQL
PID1=$!

sleep 0.4

psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq >"$OUT2" <<SQL &
BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"${UID_TEST}","role":"authenticated"}', true) \g /dev/null
SET LOCAL ROLE authenticated;
SELECT public.consent_grant('health_data', 'web');
COMMIT;
SQL
PID2=$!

STATUS=0
wait "$PID1" || STATUS=1
wait "$PID2" || STATUS=1

if [[ "$STATUS" -ne 0 ]]; then
  echo "FAIL: one or both concurrent psql sessions exited with error." >&2
  exit 1
fi

ID1=$(tr -d '[:space:]' <"$OUT1")
ID2=$(tr -d '[:space:]' <"$OUT2")

ROW_COUNT=$(psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq -c "
  SELECT count(*)
    FROM public.consent_log
   WHERE user_id = '${UID_TEST}'::uuid
     AND consent_type = 'health_data';
" | tr -d '[:space:]')

echo "Session 1 id: ${ID1}"
echo "Session 2 id: ${ID2}"
echo "consent_log rows (health_data): ${ROW_COUNT}"

if [[ -z "$ID1" || "$ID1" != "$ID2" || "$ROW_COUNT" != "1" ]]; then
  echo "FAIL: concurrency check failed (expected id1 == id2 and count == 1)." >&2
  exit 1
fi

echo "PASS: concurrent consent_grant serialized to 1 row with id=${ID1}."