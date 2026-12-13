-- 20261212_139_b_user_settings_timezone_guard.test.sql — spec 139 · Fatia B (PO-SEC-3)
--
-- Rodar após aplicar a migração (ou migração + este arquivo numa execução, como dry-run). Cada bloco
-- aborta com 'FALHA <n>: …'; o RAISE final aborta com 'TESTE 139 B OK' — nada persiste.
-- Escritas como `authenticated` com `request.jwt.claims` do próprio dono da linha (mede o trigger,
-- não a RLS).
--
--   1. válidos passam: IANA comum, UTC+14, meia hora; NULL passa
--   2. inválidos barram com 22023: 'Foo/Bar', '', 65 chars, 'posix/America/Sao_Paulo'
--   3. valor legado inválido (gravado antes do trigger) não trava update que mantém o fuso;
--      trocar para outro inválido barra
--   4. INSERT: válido e NULL passam, inválido barra

CREATE TEMP TABLE t139b_user ON COMMIT DROP AS
  SELECT user_id FROM public.user_settings ORDER BY created_at LIMIT 1;
GRANT SELECT ON t139b_user TO authenticated;

CREATE FUNCTION pg_temp.try_tz(tz text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE uid uuid := (SELECT user_id FROM t139b_user);
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    UPDATE public.user_settings SET timezone = tz WHERE user_id = uid;
    EXECUTE 'RESET ROLE';
    RETURN 'ok';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    EXECUTE 'RESET ROLE';
    RETURN 'blocked';
  END;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.try_tz(text) TO authenticated;

-- ═══ Bloco 1 — válidos ═══════════════════════════════════════════════════════
DO $$
DECLARE tz text;
BEGIN
  FOREACH tz IN ARRAY ARRAY['America/Porto_Velho', 'Pacific/Kiritimati', 'Asia/Kathmandu', 'America/Sao_Paulo'] LOOP
    IF pg_temp.try_tz(tz) <> 'ok' THEN RAISE EXCEPTION 'FALHA 1: % barrado', tz; END IF;
  END LOOP;
  IF pg_temp.try_tz(NULL) <> 'ok' THEN RAISE EXCEPTION 'FALHA 1: NULL barrado'; END IF;
END $$;

-- ═══ Bloco 2 — inválidos ═════════════════════════════════════════════════════
DO $$
DECLARE tz text;
BEGIN
  FOREACH tz IN ARRAY ARRAY['Foo/Bar', '', repeat('x', 65), 'posix/America/Sao_Paulo'] LOOP
    IF pg_temp.try_tz(tz) <> 'blocked' THEN RAISE EXCEPTION 'FALHA 2: % aceito', tz; END IF;
  END LOOP;
END $$;

-- ═══ Bloco 3 — valor legado inalterado não revalida ═════════════════════════
DO $$
DECLARE uid uuid := (SELECT user_id FROM t139b_user);
BEGIN
  ALTER TABLE public.user_settings DISABLE TRIGGER trg_user_settings_timezone_guard;
  UPDATE public.user_settings SET timezone = 'Legacy/Invalid' WHERE user_id = uid;
  ALTER TABLE public.user_settings ENABLE TRIGGER trg_user_settings_timezone_guard;
  IF pg_temp.try_tz('Legacy/Invalid') <> 'ok' THEN RAISE EXCEPTION 'FALHA 3: mesmo valor revalidado'; END IF;
  UPDATE public.user_settings SET updated_at = now() WHERE user_id = uid;
  IF pg_temp.try_tz('Other/Invalid') <> 'blocked' THEN RAISE EXCEPTION 'FALHA 3: troca para inválido aceita'; END IF;
END $$;

-- ═══ Bloco 4 — INSERT ════════════════════════════════════════════════════════
DO $$
DECLARE
  uid uuid := (SELECT user_id FROM t139b_user);
  tz text;
  res text;
BEGIN
  FOREACH tz IN ARRAY ARRAY['Pacific/Kiritimati', NULL, 'Foo/Bar'] LOOP
    DELETE FROM public.user_settings WHERE user_id = uid;
    BEGIN
      INSERT INTO public.user_settings (user_id, timezone) VALUES (uid, tz);
      res := 'ok';
    EXCEPTION WHEN SQLSTATE '22023' THEN
      res := 'blocked';
    END;
    IF res <> (CASE WHEN tz = 'Foo/Bar' THEN 'blocked' ELSE 'ok' END) THEN
      RAISE EXCEPTION 'FALHA 4: INSERT % → %', coalesce(tz, 'NULL'), res;
    END IF;
  END LOOP;
END $$;

DO $$ BEGIN RAISE EXCEPTION 'TESTE 139 B OK'; END $$;
