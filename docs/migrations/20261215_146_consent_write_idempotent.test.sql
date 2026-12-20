-- 20261215_146_consent_write_idempotent.test.sql — Spec 146 (T003)
--
-- BEGIN..ROLLBACK contra o banco QA (CON-044). Não deixa rastro.
-- Pressupõe que a migração `20261215_146_consent_write_idempotent.sql` já foi aplicada
-- (ou foi concatenada antes deste arquivo na mesma transação).
--
-- Cobertura:
--   0.  FR-014 (spec 108): privilégios de access_hook.capture_access() e public.app_version_gate
--   1.  PO-146-2: granted -> granted mesma versão retorna mesmo id e mantém 1 linha
--   2.  PO-146-2 guard: terms_privacy e international_transfer gravam 1 linha cada
--   3.  PO-146-2 guard: bump de política 0.3 -> 0.4 grava novo evento com novo id
--   4.  PO-146-3: granted -> revoked -> granted grava 3 linhas em ordem e limpa consent_revoked_at
--   5.  PO-SEC-146-1: revoked -> revoked é no-op e preserva consent_revoked_at retroativo
--   6.  C15-1: revoked -> notice_sent -> revoked segue no-op no id do revoked e preserva consent_revoked_at
--   7a. FR-002b: no-op revoked com consent_revoked_at NULL repara usando created_at do evento
--   7b. FR-002b: no-op revoked sem linha em user_settings recria usando created_at do evento
--   7c. FR-002b: no-op granted international_transfer com flag NULL repara usando created_at do evento
--   7d. FR-002b: no-op granted health_data com consent_revoked_at residual limpa para NULL
--   8a..8e. PO-SEC-146-4: ataques de service_role contra trilha só-acréscimo (UPDATE/DELETE/TRUNCATE)
--   9a..9c. PO-SEC-146-4: exclusão real de conta + ataques de service_role em linhas órfãs
--   10a..10d. PO-SEC-146-2: ACLs pós-migração em consent_write, guard, consent_grant/revoke e consent_log

BEGIN;

-- ═══════════════════════════════════════════════════════════════════════════════
-- PARTE 1 — fixtures efêmeras (Vault pepper + tabelas de resultado e ids)
-- ═══════════════════════════════════════════════════════════════════════════════
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'CONSENT_HASH_PEPPER') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'CONSENT_HASH_PEPPER',
      'Pepper efêmero de teste (146) — descartado no ROLLBACK.'
    );
  END IF;
END $$;

CREATE TABLE public._r146 (n int, caso text, esperado text, obtido text, ok boolean);
GRANT ALL ON public._r146 TO authenticated, service_role;

CREATE TABLE public._ids146 (k text PRIMARY KEY, v uuid);
GRANT SELECT ON public._ids146 TO authenticated, service_role;

INSERT INTO public._ids146 (k, v) VALUES
  ('u1',    gen_random_uuid()),
  ('u2',    gen_random_uuid()),
  ('u3',    gen_random_uuid()),
  ('u4',    gen_random_uuid()),
  ('u5',    gen_random_uuid()),
  ('u_del', gen_random_uuid());

INSERT INTO auth.users (id, instance_id, aud, role, email, created_at, updated_at)
SELECT v,
       '00000000-0000-0000-0000-000000000000'::uuid,
       'authenticated',
       'authenticated',
       k || '-146@dosiq.test',
       now(),
       now()
  FROM public._ids146;

CREATE OR REPLACE FUNCTION public._as_user_146(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', p_uid::text, 'role', 'authenticated')::text,
    true
  );
END; $fn$;
GRANT EXECUTE ON FUNCTION public._as_user_146(uuid) TO authenticated, service_role;

UPDATE public.consent_policy SET version = '0.4' WHERE id = 1;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPO 0 — FR-014 (spec 108)
-- ═══════════════════════════════════════════════════════════════════════════════
INSERT INTO public._r146 VALUES
  (1, '[0] FR-014: anon EXECUTE access_hook.capture_access()', 'true',
   has_function_privilege('anon', 'access_hook.capture_access()', 'EXECUTE')::text,
   has_function_privilege('anon', 'access_hook.capture_access()', 'EXECUTE')),
  (2, '[0] FR-014: authenticated EXECUTE access_hook.capture_access()', 'true',
   has_function_privilege('authenticated', 'access_hook.capture_access()', 'EXECUTE')::text,
   has_function_privilege('authenticated', 'access_hook.capture_access()', 'EXECUTE')),
  (3, '[0] FR-014: anon SELECT public.app_version_gate.min_supported_version', 'true',
   has_column_privilege('anon', 'public.app_version_gate', 'min_supported_version', 'SELECT')::text,
   has_column_privilege('anon', 'public.app_version_gate', 'min_supported_version', 'SELECT'));

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPOS 1 & 2 — granted -> granted (PO-146-2) e outros tipos (u1)
-- ═══════════════════════════════════════════════════════════════════════════════
SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u1'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_id1 uuid;
  v_id2 uuid;
  v_tp  uuid;
  v_it  uuid;
BEGIN
  v_id1 := public.consent_grant('health_data', 'web');
  v_id2 := public.consent_grant('health_data', 'web');
  v_tp  := public.consent_grant('terms_privacy', 'web');
  v_it  := public.consent_grant('international_transfer', 'web');

  INSERT INTO public._r146 VALUES (
    4,
    '[1] PO-146-2: granted -> granted mesma versão (u1, health_data, web)',
    'id2 = id1 (mesmo uuid não nulo)',
    format('id1=%s | id2=%s', coalesce(v_id1::text, 'NULL'), coalesce(v_id2::text, 'NULL')),
    v_id1 IS NOT NULL AND v_id2 = v_id1
  );

  INSERT INTO public._r146 VALUES (
    5,
    '[2] PO-146-2 guard: terms_privacy e international_transfer retornam ids válidos (u1)',
    'ambos não nulos e distintos de health_data',
    format('tp=%s | it=%s', coalesce(v_tp::text, 'NULL'), coalesce(v_it::text, 'NULL')),
    v_tp IS NOT NULL AND v_it IS NOT NULL AND v_tp <> v_id1 AND v_it <> v_id1
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u1     uuid := (SELECT v FROM public._ids146 WHERE k = 'u1');
  v_hd_id  uuid;
  v_cnt_hd int;
  v_cnt_tp int;
  v_cnt_it int;
BEGIN
  SELECT count(*), max(id::text)::uuid INTO v_cnt_hd, v_hd_id
    FROM public.consent_log WHERE user_id = v_u1 AND consent_type = 'health_data';
  SELECT count(*) INTO v_cnt_tp
    FROM public.consent_log WHERE user_id = v_u1 AND consent_type = 'terms_privacy';
  SELECT count(*) INTO v_cnt_it
    FROM public.consent_log WHERE user_id = v_u1 AND consent_type = 'international_transfer';

  INSERT INTO public._ids146 (k, v) VALUES ('u1_hd_id', v_hd_id);

  INSERT INTO public._r146 VALUES (
    6,
    '[1+2] PO-146-2 contagens u1: 1 health_data, 1 terms_privacy, 1 international_transfer',
    '1 / 1 / 1',
    format('%s / %s / %s', v_cnt_hd, v_cnt_tp, v_cnt_it),
    v_cnt_hd = 1 AND v_cnt_tp = 1 AND v_cnt_it = 1
  );
END $$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPO 3 — Bump de versão de política 0.3 -> 0.4 (PO-146-2 guard, u2)
-- ═══════════════════════════════════════════════════════════════════════════════
UPDATE public.consent_policy SET version = '0.3' WHERE id = 1;

SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u2'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_id_v03 uuid;
BEGIN
  v_id_v03 := public.consent_grant('health_data', 'web');
  INSERT INTO public._r146 VALUES (
    7,
    '[3a] PO-146-2 guard: grant sob política 0.3 grava id_v03 (u2)',
    'id não nulo',
    coalesce(v_id_v03::text, 'NULL'),
    v_id_v03 IS NOT NULL
  );
END $$;

RESET ROLE;
UPDATE public.consent_policy SET version = '0.4' WHERE id = 1;

SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u2'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_id_v04 uuid;
BEGIN
  v_id_v04 := public.consent_grant('health_data', 'web');
  INSERT INTO public._r146 VALUES (
    8,
    '[3b] PO-146-2 guard: grant após bump para 0.4 grava id_v04 (u2)',
    'id não nulo',
    coalesce(v_id_v04::text, 'NULL'),
    v_id_v04 IS NOT NULL
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u2       uuid := (SELECT v FROM public._ids146 WHERE k = 'u2');
  v_cnt      int;
  v_distinct int;
  v_versions text;
BEGIN
  SELECT count(*),
         count(DISTINCT id),
         string_agg(policy_version, ',' ORDER BY seq ASC)
    INTO v_cnt, v_distinct, v_versions
    FROM public.consent_log
   WHERE user_id = v_u2 AND consent_type = 'health_data';

  INSERT INTO public._r146 VALUES (
    9,
    '[3c] PO-146-2 guard: bump 0.3 -> 0.4 gera 2 linhas e ids distintos (u2)',
    '2 linhas, 2 ids, versões 0.3,0.4',
    format('%s linhas, %s ids, versões %s', v_cnt, v_distinct, coalesce(v_versions, 'NULL')),
    v_cnt = 2 AND v_distinct = 2 AND v_versions = '0.3,0.4'
  );
END $$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPO 4 — granted -> revoked -> granted (PO-146-3, u3)
-- ═══════════════════════════════════════════════════════════════════════════════
SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u3'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_g1 uuid;
  v_r1 uuid;
  v_g2 uuid;
BEGIN
  v_g1 := public.consent_grant('health_data', 'web');
  v_r1 := public.consent_revoke('health_data', 'web');
  v_g2 := public.consent_grant('health_data', 'web');

  INSERT INTO public._r146 VALUES (
    10,
    '[4a] PO-146-3: granted -> revoked -> granted retorna 3 ids distintos (u3)',
    '3 ids distintos não nulos',
    format('g1=%s | r1=%s | g2=%s', v_g1, v_r1, v_g2),
    v_g1 IS NOT NULL AND v_r1 IS NOT NULL AND v_g2 IS NOT NULL
      AND v_g1 <> v_r1 AND v_r1 <> v_g2 AND v_g1 <> v_g2
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u3      uuid := (SELECT v FROM public._ids146 WHERE k = 'u3');
  v_cnt     int;
  v_actions text;
  v_rev_at  timestamptz;
BEGIN
  SELECT count(*), string_agg(action, ',' ORDER BY seq ASC)
    INTO v_cnt, v_actions
    FROM public.consent_log
   WHERE user_id = v_u3 AND consent_type = 'health_data';

  SELECT consent_revoked_at INTO v_rev_at
    FROM public.user_settings
   WHERE user_id = v_u3;

  INSERT INTO public._r146 VALUES (
    11,
    '[4b] PO-146-3: trilha com 3 linhas em ordem e consent_revoked_at NULL (u3)',
    '3 linhas (granted,revoked,granted) | consent_revoked_at=NULL',
    format('%s linhas (%s) | consent_revoked_at=%s', v_cnt, coalesce(v_actions, 'NULL'), coalesce(v_rev_at::text, 'NULL')),
    v_cnt = 3 AND v_actions = 'granted,revoked,granted' AND v_rev_at IS NULL
  );
END $$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPOS 5 & 6 — revoked -> revoked preserva consent_revoked_at (PO-SEC-146-1)
--                + revoked -> notice_sent -> revoked (C15-1) (u4)
-- ═══════════════════════════════════════════════════════════════════════════════
SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u4'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_rev1 uuid;
BEGIN
  v_rev1 := public.consent_revoke('health_data', 'web');
  INSERT INTO public._r146 VALUES (
    12,
    '[5a] PO-SEC-146-1: 1º revoke grava evento (u4)',
    'id não nulo',
    coalesce(v_rev1::text, 'NULL'),
    v_rev1 IS NOT NULL
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u4     uuid := (SELECT v FROM public._ids146 WHERE k = 'u4');
  v_rev_id uuid;
BEGIN
  SELECT id INTO v_rev_id
    FROM public.consent_log
   WHERE user_id = v_u4 AND consent_type = 'health_data' AND action = 'revoked'
   ORDER BY seq DESC LIMIT 1;

  INSERT INTO public._ids146 (k, v) VALUES ('u4_rev_id', v_rev_id);

  UPDATE public.user_settings
     SET consent_revoked_at = now() - interval '10 days'
   WHERE user_id = v_u4;
END $$;

SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u4'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_rev1 uuid := (SELECT v FROM public._ids146 WHERE k = 'u4_rev_id');
  v_rev2 uuid;
BEGIN
  v_rev2 := public.consent_revoke('health_data', 'web');
  INSERT INTO public._r146 VALUES (
    13,
    '[5b] PO-SEC-146-1: 2º revoke retorna mesmo id (no-op) (u4)',
    v_rev1::text,
    coalesce(v_rev2::text, 'NULL'),
    v_rev2 = v_rev1
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u4     uuid := (SELECT v FROM public._ids146 WHERE k = 'u4');
  v_cnt    int;
  v_rev_at timestamptz;
BEGIN
  SELECT count(*) INTO v_cnt
    FROM public.consent_log
   WHERE user_id = v_u4 AND consent_type = 'health_data' AND action = 'revoked';

  SELECT consent_revoked_at INTO v_rev_at
    FROM public.user_settings
   WHERE user_id = v_u4;

  INSERT INTO public._r146 VALUES (
    14,
    '[5c] PO-SEC-146-1: 1 linha revoked e consent_revoked_at intacto (now - 10d) (u4)',
    format('1 linha | %s', (now() - interval '10 days')::text),
    format('%s linha(s) | %s', v_cnt, coalesce(v_rev_at::text, 'NULL')),
    v_cnt = 1 AND v_rev_at = now() - interval '10 days'
  );
END $$;

-- Grupo 6: evento do controlador `notice_sent` intercalado não quebra no-op do revoked
DO $$
DECLARE
  v_u4 uuid := (SELECT v FROM public._ids146 WHERE k = 'u4');
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  PERFORM public.consent_controller_event(v_u4, 'notice_sent', 'health_data');
END $$;

SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u4'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_rev1 uuid := (SELECT v FROM public._ids146 WHERE k = 'u4_rev_id');
  v_rev3 uuid;
BEGIN
  v_rev3 := public.consent_revoke('health_data', 'web');
  INSERT INTO public._r146 VALUES (
    15,
    '[6a] C15-1: revoked -> notice_sent -> revoked retorna mesmo id do revoked (u4)',
    v_rev1::text,
    coalesce(v_rev3::text, 'NULL'),
    v_rev3 = v_rev1
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u4          uuid := (SELECT v FROM public._ids146 WHERE k = 'u4');
  v_cnt_revoked int;
  v_cnt_total   int;
  v_rev_at      timestamptz;
BEGIN
  SELECT count(*) FILTER (WHERE action = 'revoked'), count(*)
    INTO v_cnt_revoked, v_cnt_total
    FROM public.consent_log
   WHERE user_id = v_u4 AND consent_type = 'health_data';

  SELECT consent_revoked_at INTO v_rev_at
    FROM public.user_settings
   WHERE user_id = v_u4;

  INSERT INTO public._r146 VALUES (
    16,
    '[6b] C15-1: 1 revoked (2 total c/ notice_sent) e consent_revoked_at intacto (u4)',
    format('1 revoked / 2 total | %s', (now() - interval '10 days')::text),
    format('%s revoked / %s total | %s', v_cnt_revoked, v_cnt_total, coalesce(v_rev_at::text, 'NULL')),
    v_cnt_revoked = 1 AND v_cnt_total = 2 AND v_rev_at = now() - interval '10 days'
  );
END $$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPO 7 — No-op repara estado derivado divergente com timestamp do evento (FR-002b)
-- ═══════════════════════════════════════════════════════════════════════════════
-- 7a: health_data/revoked com consent_revoked_at NULL
DO $$
DECLARE
  v_u5     uuid := (SELECT v FROM public._ids146 WHERE k = 'u5');
  v_rev_id uuid;
BEGIN
  INSERT INTO public.consent_log (user_id, subject_hash, consent_type, action, policy_version, platform, created_at)
  VALUES (v_u5, public.consent_subject_hash('u5-146@dosiq.test'), 'health_data', 'revoked', '0.4', 'web', now() - interval '5 days')
  RETURNING id INTO v_rev_id;

  INSERT INTO public._ids146 (k, v) VALUES ('u5_rev_id', v_rev_id);

  UPDATE public.user_settings SET consent_revoked_at = NULL WHERE user_id = v_u5;
END $$;

SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u5'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_expected uuid := (SELECT v FROM public._ids146 WHERE k = 'u5_rev_id');
  v_res      uuid;
BEGIN
  v_res := public.consent_revoke('health_data', 'web');
  INSERT INTO public._r146 VALUES (
    17,
    '[7a-1] FR-002b: no-op revoked com consent_revoked_at NULL retorna id existente (u5)',
    v_expected::text,
    coalesce(v_res::text, 'NULL'),
    v_res = v_expected
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u5     uuid := (SELECT v FROM public._ids146 WHERE k = 'u5');
  v_cnt    int;
  v_rev_at timestamptz;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.consent_log WHERE user_id = v_u5 AND consent_type = 'health_data';
  SELECT consent_revoked_at INTO v_rev_at FROM public.user_settings WHERE user_id = v_u5;

  INSERT INTO public._r146 VALUES (
    18,
    '[7a-2] FR-002b: repara consent_revoked_at = now() - 5d com 1 linha no log (u5)',
    format('1 linha | %s', (now() - interval '5 days')::text),
    format('%s linha(s) | %s', v_cnt, coalesce(v_rev_at::text, 'NULL')),
    v_cnt = 1 AND v_rev_at = now() - interval '5 days'
  );
END $$;

-- 7b: health_data/revoked sem linha em user_settings
DELETE FROM public.user_settings WHERE user_id = (SELECT v FROM public._ids146 WHERE k = 'u5');

SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u5'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_expected uuid := (SELECT v FROM public._ids146 WHERE k = 'u5_rev_id');
  v_res      uuid;
BEGIN
  v_res := public.consent_revoke('health_data', 'web');
  INSERT INTO public._r146 VALUES (
    19,
    '[7b-1] FR-002b: no-op revoked sem user_settings retorna id existente (u5)',
    v_expected::text,
    coalesce(v_res::text, 'NULL'),
    v_res = v_expected
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u5     uuid := (SELECT v FROM public._ids146 WHERE k = 'u5');
  v_cnt    int;
  v_rev_at timestamptz;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.consent_log WHERE user_id = v_u5 AND consent_type = 'health_data';
  SELECT consent_revoked_at INTO v_rev_at FROM public.user_settings WHERE user_id = v_u5;

  INSERT INTO public._r146 VALUES (
    20,
    '[7b-2] FR-002b: recria user_settings com consent_revoked_at = now() - 5d e 1 linha no log (u5)',
    format('1 linha | %s', (now() - interval '5 days')::text),
    format('%s linha(s) | %s', v_cnt, coalesce(v_rev_at::text, 'NULL')),
    v_cnt = 1 AND v_rev_at = now() - interval '5 days'
  );
END $$;

-- 7c: international_transfer/granted com international_transfer_granted_at NULL
DO $$
DECLARE
  v_u5    uuid := (SELECT v FROM public._ids146 WHERE k = 'u5');
  v_tr_id uuid;
BEGIN
  INSERT INTO public.consent_log (user_id, subject_hash, consent_type, action, policy_version, platform, created_at)
  VALUES (v_u5, public.consent_subject_hash('u5-146@dosiq.test'), 'international_transfer', 'granted', '0.4', 'web', now() - interval '3 days')
  RETURNING id INTO v_tr_id;

  INSERT INTO public._ids146 (k, v) VALUES ('u5_tr_id', v_tr_id);

  UPDATE public.user_settings SET international_transfer_granted_at = NULL WHERE user_id = v_u5;
END $$;

SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u5'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_expected uuid := (SELECT v FROM public._ids146 WHERE k = 'u5_tr_id');
  v_res      uuid;
BEGIN
  v_res := public.consent_grant('international_transfer', 'web');
  INSERT INTO public._r146 VALUES (
    21,
    '[7c-1] FR-002b: no-op granted international_transfer retorna id existente (u5)',
    v_expected::text,
    coalesce(v_res::text, 'NULL'),
    v_res = v_expected
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u5    uuid := (SELECT v FROM public._ids146 WHERE k = 'u5');
  v_cnt   int;
  v_tr_at timestamptz;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.consent_log WHERE user_id = v_u5 AND consent_type = 'international_transfer';
  SELECT international_transfer_granted_at INTO v_tr_at FROM public.user_settings WHERE user_id = v_u5;

  INSERT INTO public._r146 VALUES (
    22,
    '[7c-2] FR-002b: repara international_transfer_granted_at = now() - 3d e 1 linha no log (u5)',
    format('1 linha | %s', (now() - interval '3 days')::text),
    format('%s linha(s) | %s', v_cnt, coalesce(v_tr_at::text, 'NULL')),
    v_cnt = 1 AND v_tr_at = now() - interval '3 days'
  );
END $$;

-- 7d: health_data/granted com consent_revoked_at residual
UPDATE public.user_settings
   SET consent_revoked_at = now()
 WHERE user_id = (SELECT v FROM public._ids146 WHERE k = 'u1');

SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u1'));
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_expected uuid := (SELECT v FROM public._ids146 WHERE k = 'u1_hd_id');
  v_res      uuid;
BEGIN
  v_res := public.consent_grant('health_data', 'web');
  INSERT INTO public._r146 VALUES (
    23,
    '[7d-1] FR-002b: no-op granted health_data com consent_revoked_at residual retorna id existente (u1)',
    v_expected::text,
    coalesce(v_res::text, 'NULL'),
    v_res = v_expected
  );
END $$;

RESET ROLE;

DO $$
DECLARE
  v_u1     uuid := (SELECT v FROM public._ids146 WHERE k = 'u1');
  v_cnt    int;
  v_rev_at timestamptz;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.consent_log WHERE user_id = v_u1 AND consent_type = 'health_data';
  SELECT consent_revoked_at INTO v_rev_at FROM public.user_settings WHERE user_id = v_u1;

  INSERT INTO public._r146 VALUES (
    24,
    '[7d-2] FR-002b: limpa consent_revoked_at para NULL e mantém 1 linha no log (u1)',
    '1 linha | NULL',
    format('%s linha(s) | %s', v_cnt, coalesce(v_rev_at::text, 'NULL')),
    v_cnt = 1 AND v_rev_at IS NULL
  );
END $$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPO 8 — Ataques de service_role contra trilha só-acréscimo (PO-SEC-146-4)
-- ═══════════════════════════════════════════════════════════════════════════════
SET LOCAL ROLE service_role;

DO $$
DECLARE
  v_target uuid := (SELECT v FROM public._ids146 WHERE k = 'u1_hd_id');
BEGIN
  -- 8a: UPDATE action
  BEGIN
    UPDATE public.consent_log SET action = 'revoked' WHERE id = v_target;
    INSERT INTO public._r146 VALUES (25, '[8a] PO-SEC-146-4: service_role UPDATE action', 'consent_log_append_only', 'UPDATE PASSOU', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (25, '[8a] PO-SEC-146-4: service_role UPDATE action', 'consent_log_append_only', SQLERRM, SQLERRM = 'consent_log_append_only');
  END;

  -- 8b: UPDATE created_at
  BEGIN
    UPDATE public.consent_log SET created_at = now() - interval '1 year' WHERE id = v_target;
    INSERT INTO public._r146 VALUES (26, '[8b] PO-SEC-146-4: service_role UPDATE created_at', 'consent_log_append_only', 'UPDATE PASSOU', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (26, '[8b] PO-SEC-146-4: service_role UPDATE created_at', 'consent_log_append_only', SQLERRM, SQLERRM = 'consent_log_append_only');
  END;

  -- 8c: UPDATE user_id = NULL e action = 'revoked'
  BEGIN
    UPDATE public.consent_log SET user_id = NULL, action = 'revoked' WHERE id = v_target;
    INSERT INTO public._r146 VALUES (27, '[8c] PO-SEC-146-4: service_role UPDATE user_id=NULL + action', 'consent_log_append_only', 'UPDATE PASSOU', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (27, '[8c] PO-SEC-146-4: service_role UPDATE user_id=NULL + action', 'consent_log_append_only', SQLERRM, SQLERRM = 'consent_log_append_only');
  END;

  -- 8d: DELETE
  BEGIN
    DELETE FROM public.consent_log WHERE id = v_target;
    INSERT INTO public._r146 VALUES (28, '[8d] PO-SEC-146-4: service_role DELETE', 'consent_log_append_only', 'DELETE PASSOU', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (28, '[8d] PO-SEC-146-4: service_role DELETE', 'consent_log_append_only', SQLERRM, SQLERRM = 'consent_log_append_only');
  END;

  -- 8e: TRUNCATE
  BEGIN
    TRUNCATE public.consent_log;
    INSERT INTO public._r146 VALUES (29, '[8e] PO-SEC-146-4: service_role TRUNCATE', 'SQLSTATE 42501', 'TRUNCATE PASSOU', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (29, '[8e] PO-SEC-146-4: service_role TRUNCATE', 'SQLSTATE 42501', SQLSTATE || ': ' || SQLERRM, SQLSTATE = '42501');
  END;
END $$;

RESET ROLE;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPO 9 — Exclusão real de conta + ataques em linhas órfãs (PO-SEC-146-4)
-- ═══════════════════════════════════════════════════════════════════════════════
SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u_del'));
SET LOCAL ROLE authenticated;
SELECT public.consent_grant('health_data', 'web');
SELECT public.delete_user_account();
RESET ROLE;

DO $$
DECLARE
  v_u_del     uuid := (SELECT v FROM public._ids146 WHERE k = 'u_del');
  v_hash      text := public.consent_subject_hash('u_del-146@dosiq.test');
  v_auth_cnt  int;
  v_log_cnt   int;
  v_null_cnt  int;
  v_actions   text;
  v_orphan_id uuid;
BEGIN
  SELECT count(*) INTO v_auth_cnt FROM auth.users WHERE id = v_u_del;

  SELECT count(*),
         count(*) FILTER (WHERE user_id IS NULL),
         string_agg(action, ',' ORDER BY seq ASC)
    INTO v_log_cnt, v_null_cnt, v_actions
    FROM public.consent_log
   WHERE subject_hash = v_hash;

  SELECT id INTO v_orphan_id
    FROM public.consent_log
   WHERE subject_hash = v_hash
   ORDER BY seq ASC LIMIT 1;

  IF v_orphan_id IS NOT NULL THEN
    INSERT INTO public._ids146 (k, v) VALUES ('orphan_id', v_orphan_id);
  END IF;

  INSERT INTO public._r146 VALUES (
    30,
    '[9a] PO-SEC-146-4: delete_user_account() real apaga auth.users e deixa 2 órfãs (granted,account_deleted)',
    'auth=0 | log=2 | user_id_null=2 | actions=granted,account_deleted',
    format('auth=%s | log=%s | user_id_null=%s | actions=%s', v_auth_cnt, v_log_cnt, v_null_cnt, coalesce(v_actions, 'NULL')),
    v_auth_cnt = 0 AND v_log_cnt = 2 AND v_null_cnt = 2 AND v_actions = 'granted,account_deleted'
  );
END $$;

SET LOCAL ROLE service_role;

DO $$
DECLARE
  v_orphan uuid := (SELECT v FROM public._ids146 WHERE k = 'orphan_id');
  v_u1     uuid := (SELECT v FROM public._ids146 WHERE k = 'u1');
BEGIN
  -- 9b: UPDATE user_id = NULL em linha já órfã
  BEGIN
    UPDATE public.consent_log SET user_id = NULL WHERE id = v_orphan;
    INSERT INTO public._r146 VALUES (31, '[9b] PO-SEC-146-4: service_role UPDATE user_id=NULL em linha órfã', 'consent_log_append_only', 'UPDATE PASSOU', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (31, '[9b] PO-SEC-146-4: service_role UPDATE user_id=NULL em linha órfã', 'consent_log_append_only', SQLERRM, SQLERRM = 'consent_log_append_only');
  END;

  -- 9c: UPDATE user_id = u1 em linha órfã
  BEGIN
    UPDATE public.consent_log SET user_id = v_u1 WHERE id = v_orphan;
    INSERT INTO public._r146 VALUES (32, '[9c] PO-SEC-146-4: service_role UPDATE user_id=u1 em linha órfã', 'consent_log_append_only', 'UPDATE PASSOU', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (32, '[9c] PO-SEC-146-4: service_role UPDATE user_id=u1 em linha órfã', 'consent_log_append_only', SQLERRM, SQLERRM = 'consent_log_append_only');
  END;
END $$;

RESET ROLE;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPO 10 — ACLs pós-migração (PO-SEC-146-2)
-- ═══════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_cw_public   boolean;
  v_cw_roles    boolean;
  v_gd_public   boolean;
  v_gd_roles    boolean;
  v_gr_ok       boolean;
  v_rv_ok       boolean;
  v_gr_public   boolean;
  v_rv_public   boolean;
  v_trunc_srv   boolean;
  v_sel_action  boolean;
  v_sel_hash    boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = 'public.consent_write(text,text,text)'::regprocedure
       AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  ) INTO v_cw_public;

  v_cw_roles := NOT has_function_privilege('anon',          'public.consent_write(text,text,text)', 'EXECUTE')
            AND NOT has_function_privilege('authenticated', 'public.consent_write(text,text,text)', 'EXECUTE')
            AND NOT has_function_privilege('service_role',  'public.consent_write(text,text,text)', 'EXECUTE');

  INSERT INTO public._r146 VALUES (
    33,
    '[10a] PO-SEC-146-2: consent_write(text,text,text) fechada para PUBLIC/anon/authenticated/service_role',
    'public_exec=false | roles_denied=true',
    format('public_exec=%s | roles_denied=%s', v_cw_public, v_cw_roles),
    NOT v_cw_public AND v_cw_roles
  );

  SELECT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = 'public.guard_consent_log_append_only()'::regprocedure
       AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  ) INTO v_gd_public;

  v_gd_roles := NOT has_function_privilege('anon',          'public.guard_consent_log_append_only()', 'EXECUTE')
            AND NOT has_function_privilege('authenticated', 'public.guard_consent_log_append_only()', 'EXECUTE')
            AND NOT has_function_privilege('service_role',  'public.guard_consent_log_append_only()', 'EXECUTE');

  INSERT INTO public._r146 VALUES (
    34,
    '[10b] PO-SEC-146-2: guard_consent_log_append_only() fechada para PUBLIC/anon/authenticated/service_role',
    'public_exec=false | roles_denied=true',
    format('public_exec=%s | roles_denied=%s', v_gd_public, v_gd_roles),
    NOT v_gd_public AND v_gd_roles
  );

  SELECT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = 'public.consent_grant(text,text)'::regprocedure
       AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  ) INTO v_gr_public;

  SELECT EXISTS (
    SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = 'public.consent_revoke(text,text)'::regprocedure
       AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
  ) INTO v_rv_public;

  v_gr_ok := has_function_privilege('authenticated', 'public.consent_grant(text,text)', 'EXECUTE')
         AND has_function_privilege('service_role',  'public.consent_grant(text,text)', 'EXECUTE')
         AND NOT has_function_privilege('anon',      'public.consent_grant(text,text)', 'EXECUTE')
         AND NOT v_gr_public;

  v_rv_ok := has_function_privilege('authenticated', 'public.consent_revoke(text,text)', 'EXECUTE')
         AND has_function_privilege('service_role',  'public.consent_revoke(text,text)', 'EXECUTE')
         AND NOT has_function_privilege('anon',      'public.consent_revoke(text,text)', 'EXECUTE')
         AND NOT v_rv_public;

  INSERT INTO public._r146 VALUES (
    35,
    '[10c] PO-SEC-146-2: consent_grant/consent_revoke liberadas a authenticated/service_role e negadas a anon/PUBLIC',
    'grant=true | revoke=true',
    format('grant=%s | revoke=%s', v_gr_ok, v_rv_ok),
    v_gr_ok AND v_rv_ok
  );

  v_trunc_srv  := has_table_privilege('service_role', 'public.consent_log', 'TRUNCATE');
  v_sel_action := has_column_privilege('authenticated', 'public.consent_log', 'action', 'SELECT');
  v_sel_hash   := has_column_privilege('authenticated', 'public.consent_log', 'subject_hash', 'SELECT');

  INSERT INTO public._r146 VALUES (
    36,
    '[10d] PO-SEC-146-2: consent_log TRUNCATE negado a service_role; SELECT(action)=true e SELECT(subject_hash)=false para authenticated',
    'trunc_srv=false | sel_action=true | sel_hash=false',
    format('trunc_srv=%s | sel_action=%s | sel_hash=%s', v_trunc_srv, v_sel_action, v_sel_hash),
    NOT v_trunc_srv AND v_sel_action AND NOT v_sel_hash
  );
END $$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- GRUPO 11 — Guardas contra argumentos NULL em consent_write (R1-F2 / R-270)
-- ═══════════════════════════════════════════════════════════════════════════════
SELECT public._as_user_146((SELECT v FROM public._ids146 WHERE k = 'u1'));
SET LOCAL ROLE authenticated;

DO $$
BEGIN
  BEGIN
    PERFORM public.consent_grant('health_data', NULL);
    INSERT INTO public._r146 VALUES (37, '[11a] R1-F2: consent_grant(health_data, NULL) recusa no idempotente', 'consent_platform_invalid', 'RETORNOU SEM ERRO', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (37, '[11a] R1-F2: consent_grant(health_data, NULL) recusa no idempotente', 'consent_platform_invalid', SQLERRM, SQLERRM = 'consent_platform_invalid');
  END;

  BEGIN
    PERFORM public.consent_grant(NULL, 'web');
    INSERT INTO public._r146 VALUES (38, '[11b] R1-F2: consent_grant(NULL, web) recusa antes do lock', 'consent_type_invalid', 'RETORNOU SEM ERRO', false);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public._r146 VALUES (38, '[11b] R1-F2: consent_grant(NULL, web) recusa antes do lock', 'consent_type_invalid', SQLERRM, SQLERRM = 'consent_type_invalid');
  END;
END $$;

RESET ROLE;

-- ═══════════════════════════════════════════════════════════════════════════════
-- RESULTADO
-- ═══════════════════════════════════════════════════════════════════════════════
SELECT n,
       CASE WHEN ok THEN 'PASS' ELSE '*** FAIL ***' END AS r,
       caso, esperado, obtido
  FROM public._r146
 ORDER BY n;

ROLLBACK;
