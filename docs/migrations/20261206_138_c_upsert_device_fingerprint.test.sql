-- 20261206_138_c_upsert_device_fingerprint.test.sql — spec 138 · Fatia C (PO-138-10 · PO-SEC-138-1)
--
-- Rodar após aplicar a migração (ou migração + este arquivo numa execução, como dry-run). Cada bloco
-- aborta com 'FALHA <n>: …'; o RAISE final aborta com 'TESTE 138 C OK' — nada persiste.
-- Chamadas como `authenticated` com `request.jwt.claims` (auth.uid() real); asserções após RESET ROLE.
-- Identificadores: fingerprints '138C:*', tokens 'T138C:*' — nada colide com dado real.
--
--   1. PO-138-10   token novo desativa os antigos da conta com o mesmo fp, COM install_id
--                  (reinstalação); outro fp, outro canal e o próprio token intactos
--   2. PO-SEC-138-1 outra conta com o mesmo fp: intacta
--   3. fp vazio / NULL não dispara o fallback
--   4. guard: re-registro do mesmo token é idempotente
--   5. anon sem EXECUTE (42501)

CREATE TEMP TABLE t138c_users ON COMMIT DROP AS
  SELECT id, row_number() OVER (ORDER BY created_at) AS n
    FROM (SELECT id, created_at FROM auth.users ORDER BY created_at LIMIT 2) u;
GRANT SELECT ON t138c_users TO authenticated;

CREATE FUNCTION pg_temp.u(k int) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM t138c_users WHERE n = k $$;

CREATE FUNCTION pg_temp.active(tok text) RETURNS boolean LANGUAGE sql AS $$
  SELECT coalesce((SELECT is_active FROM public.notification_devices WHERE push_token = tok), false)
$$;
GRANT EXECUTE ON FUNCTION pg_temp.u(int) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.active(text) TO authenticated;

-- ═══ Bloco 1 — PO-138-10 ═════════════════════════════════════════════════════
DO $$
DECLARE a uuid := pg_temp.u(1); b uuid := pg_temp.u(2);
BEGIN
  -- B primeiro: mesmo modelo/SO que A (fingerprint idêntico), outra pessoa
  PERFORM set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.upsert_notification_device('expo', 'T138C:B', 'android', 'native', 'x', '138C:F', '0.35.0', false, gen_random_uuid());

  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  -- A: 2 instalações mortas do mesmo aparelho (ids distintos), outro aparelho, e o canal LA do mesmo aparelho
  PERFORM public.upsert_notification_device('expo', 'T138C:old1', 'android', 'native', 'x', '138C:F', '0.34.0', false, gen_random_uuid());
  PERFORM public.upsert_notification_device('expo', 'T138C:old2', 'android', 'native', 'x', '138C:F', '0.35.0', false, gen_random_uuid());
  PERFORM public.upsert_notification_device('expo', 'T138C:other', 'android', 'native', 'x', '138C:G', '0.35.0', false, gen_random_uuid());
  PERFORM public.upsert_notification_device('apns_liveactivity', 'T138C:la', 'ios', 'native', 'x', '138C:F', '0.35.0', false, gen_random_uuid());
  -- Reinstalação: token novo, install_id novo, mesmo fingerprint
  PERFORM public.upsert_notification_device('expo', 'T138C:new', 'android', 'native', 'x', '138C:F', '0.35.0', false, gen_random_uuid());
  EXECUTE 'RESET ROLE';

  IF pg_temp.active('T138C:old1') OR pg_temp.active('T138C:old2') THEN
    RAISE EXCEPTION 'FALHA 1: token de instalação morta (mesmo fp, com install_id) seguiu ativo';
  END IF;
  IF NOT pg_temp.active('T138C:new') THEN RAISE EXCEPTION 'FALHA 1: token novo inativo (INV-3)'; END IF;
  IF NOT pg_temp.active('T138C:other') THEN RAISE EXCEPTION 'FALHA 1: outro aparelho da conta afetado (AC-4.3)'; END IF;
  IF NOT pg_temp.active('T138C:la') THEN RAISE EXCEPTION 'FALHA 1: outro canal afetado'; END IF;

  -- ═══ Bloco 2 — PO-SEC-138-1 ═══
  IF NOT pg_temp.active('T138C:B') THEN RAISE EXCEPTION 'FALHA 2: conta B (mesmo fp) afetada por A'; END IF;
  RAISE NOTICE 'blocos 1-2 ok';
END $$;

-- ═══ Bloco 3 — fp vazio / NULL ══════════════════════════════════════════════
DO $$
DECLARE a uuid := pg_temp.u(1);
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.upsert_notification_device('expo', 'T138C:e1', 'android', 'native', 'x', '', '0.35.0', false, gen_random_uuid());
  PERFORM public.upsert_notification_device('expo', 'T138C:e2', 'android', 'native', 'x', '', '0.35.0', false, gen_random_uuid());
  PERFORM public.upsert_notification_device('expo', 'T138C:n1', 'android', 'native', 'x', NULL, '0.35.0', false, gen_random_uuid());
  PERFORM public.upsert_notification_device('expo', 'T138C:n2', 'android', 'native', 'x', NULL, '0.35.0', false, gen_random_uuid());
  EXECUTE 'RESET ROLE';
  IF NOT pg_temp.active('T138C:e1') THEN RAISE EXCEPTION 'FALHA 3: fp vazio disparou o fallback'; END IF;
  IF NOT pg_temp.active('T138C:n1') THEN RAISE EXCEPTION 'FALHA 3: fp NULL disparou o fallback'; END IF;
  RAISE NOTICE 'bloco 3 ok';
END $$;

-- ═══ Bloco 4 — guard: re-registro idempotente ════════════════════════════════
DO $$
DECLARE a uuid := pg_temp.u(1); n0 int; n1 int;
BEGIN
  SELECT count(*) INTO n0 FROM public.notification_devices WHERE push_token LIKE 'T138C:%' AND is_active;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.upsert_notification_device('expo', 'T138C:new', 'android', 'native', 'x', '138C:F', '0.35.0', false, gen_random_uuid());
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO n1 FROM public.notification_devices WHERE push_token LIKE 'T138C:%' AND is_active;
  IF n0 <> n1 OR NOT pg_temp.active('T138C:new') THEN
    RAISE EXCEPTION 'FALHA 4: re-registro mudou o conjunto ativo (% → %)', n0, n1;
  END IF;
  RAISE NOTICE 'bloco 4 ok';
END $$;

-- ═══ Bloco 5 — anon ═════════════════════════════════════════════════════════
DO $$
DECLARE st text;
BEGIN
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM public.upsert_notification_device('expo', 'T138C:anon', 'ios', 'native', 'x', '138C:F', '0.35.0', false, NULL);
    st := 'sem erro';
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE;
  END;
  EXECUTE 'RESET ROLE';
  IF st <> '42501' THEN RAISE EXCEPTION 'FALHA 5: anon executou (%)', st; END IF;
  RAISE NOTICE 'bloco 5 ok';
END $$;

DO $$ BEGIN RAISE EXCEPTION 'TESTE 138 C OK — 5 blocos verdes (rollback proposital)'; END $$;
