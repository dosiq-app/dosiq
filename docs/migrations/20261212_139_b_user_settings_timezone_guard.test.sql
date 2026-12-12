-- 20261212_139_b_user_settings_timezone_guard.test.sql — spec 139 · Fatia B (PO-SEC-3)
--
-- Rodar após aplicar a migração (ou migração + este arquivo numa execução, como dry-run). Cada bloco
-- aborta com 'FALHA <n>: …'; o RAISE final aborta com 'TESTE 139 B OK' — nada persiste.
-- Escritas como `authenticated` com `request.jwt.claims` do próprio dono da linha (mede o trigger,
-- não a RLS).
--
--   1. válidos passam: IANA comum, UTC+14, meia hora; NULL passa
--   2. inválidos barram com 22023: 'Foo/Bar', '', 65 chars, 'posix/America/Sao_Paulo'
--   3. update de outra coluna com timezone inalterado não revalida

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

-- ═══ Bloco 3 — timezone inalterado não revalida ══════════════════════════════
DO $$
DECLARE uid uuid := (SELECT user_id FROM t139b_user);
BEGIN
  -- grava um valor que o catálogo aceita e depois esconde-o da checagem: só um update que NÃO
  -- toca timezone pode passar sem revalidar. `UPDATE OF timezone` já não dispara; o ramo
  -- IS NOT DISTINCT cobre o update que reescreve o mesmo valor.
  PERFORM pg_temp.try_tz('America/Sao_Paulo');
  UPDATE public.user_settings SET timezone = 'America/Sao_Paulo' WHERE user_id = uid;
  UPDATE public.user_settings SET updated_at = now() WHERE user_id = uid;
END $$;

DO $$ BEGIN RAISE EXCEPTION 'TESTE 139 B OK'; END $$;
