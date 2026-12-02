-- 20261202_136_release_notification_device.test.sql — spec 136 / T011
--
-- Rodar: conteúdo da migração + ESTE arquivo numa única execução (dry-run) ou só este arquivo após
-- aplicar. Cada bloco aborta com 'FALHA <bloco>: …'; o RAISE final aborta com 'TESTE 136 OK' — a
-- transação inteira volta, nada persiste.
--
-- Chamadas às RPCs rodam como `authenticated` com `request.jwt.claims` real (auth.uid() real, nunca
-- service_role). Asserções leem após RESET ROLE. Tokens 'T136:*' — não colidem com dado real.
--
-- Blocos:
--   1. PO-SEC-4 / PO-136-5  anon sem EXECUTE (42501); sem sessão ⇒ 'not authenticated'
--   2. PO-136-1             regressão: B com permissão (upsert) reivindica ⇒ nada ativo p/ A
--   3. PO-136-2 / PO-SEC-3  B nega ⇒ release ⇒ linha de A inativa + 1 evento em A, sem token
--   4. PO-136-3             idem com provider apns_liveactivity
--   5. PO-SEC-2             A faz upsert de novo ⇒ MESMA linha reativa para A
--   6. PO-SEC-4 / F3        inexistente, próprio, já inativo, provider inválido: void, sem evento extra
--   7. PO-SEC-4             função com SET search_path TO '' e SECURITY DEFINER

CREATE TEMP TABLE t136_users ON COMMIT DROP AS
  SELECT id, row_number() OVER (ORDER BY created_at) AS n
    FROM (SELECT id, created_at FROM auth.users ORDER BY created_at LIMIT 2) u;
GRANT SELECT ON t136_users TO authenticated;

CREATE FUNCTION pg_temp.u(k int) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM t136_users WHERE n = k $$;
CREATE FUNCTION pg_temp.as_user(k int) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated')::text, true);
END $$;
CREATE FUNCTION pg_temp.released(owner uuid) RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM public.dose_critical_events WHERE user_id = owner AND event = 'token_released'
$$;
GRANT EXECUTE ON FUNCTION pg_temp.u(int) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(int) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.released(uuid) TO authenticated;

-- ═══ Bloco 1 — anon / sem sessão ════════════════════════════════════════════
DO $$
DECLARE ok boolean := false;
BEGIN
  IF has_function_privilege('anon', 'public.release_notification_device(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FALHA 1: anon tem EXECUTE';
  END IF;
  IF has_function_privilege('public', 'public.release_notification_device(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FALHA 1: PUBLIC tem EXECUTE';
  END IF;
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN
    PERFORM public.release_notification_device('expo', 'T136:x');
  EXCEPTION WHEN insufficient_privilege THEN ok := true;
  END;
  EXECUTE 'RESET ROLE';
  IF NOT ok THEN RAISE EXCEPTION 'FALHA 1: anon não recebeu 42501'; END IF;

  ok := false;
  PERFORM set_config('request.jwt.claims', '{}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.release_notification_device('expo', 'T136:x');
  EXCEPTION WHEN OTHERS THEN ok := SQLERRM = 'not authenticated';
  END;
  EXECUTE 'RESET ROLE';
  IF NOT ok THEN RAISE EXCEPTION 'FALHA 1: chamada sem sessão não foi recusada'; END IF;
END $$;

-- ═══ Bloco 2 — PO-136-1 (regressão do upsert) ══════════════════════════════════
DO $$
DECLARE a uuid := pg_temp.u(1); b uuid := pg_temp.u(2); n int;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM pg_temp.as_user(1);
  PERFORM public.upsert_notification_device('expo', 'T136:1', 'ios', 'native', 'x', '136:F1', '0.35.0');
  PERFORM pg_temp.as_user(2);
  PERFORM public.upsert_notification_device('expo', 'T136:1', 'ios', 'native', 'x', '136:F1', '0.35.0');
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO n FROM public.notification_devices
   WHERE provider = 'expo' AND push_token = 'T136:1' AND is_active AND user_id <> b;
  IF n <> 0 THEN RAISE EXCEPTION 'FALHA 2: token ativo para conta diferente de B (%)', n; END IF;
END $$;

-- ═══ Bloco 3 — PO-136-2 / PO-SEC-3 (B nega ⇒ release) ════════════════════════════
DO $$
DECLARE a uuid := pg_temp.u(1); n int; before int := pg_temp.released(pg_temp.u(1));
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM pg_temp.as_user(1);
  PERFORM public.upsert_notification_device('expo', 'T136:2', 'android', 'native', 'x', '136:F2', '0.35.0');
  PERFORM pg_temp.as_user(2);
  PERFORM public.release_notification_device('expo', 'T136:2');
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO n FROM public.notification_devices
   WHERE provider = 'expo' AND push_token = 'T136:2' AND is_active;
  IF n <> 0 THEN RAISE EXCEPTION 'FALHA 3: token segue ativo (%)', n; END IF;
  SELECT count(*) INTO n FROM public.notification_devices
   WHERE provider = 'expo' AND push_token = 'T136:2' AND user_id = a;
  IF n <> 1 THEN RAISE EXCEPTION 'FALHA 3: linha de A removida ou movida (%)', n; END IF;
  IF pg_temp.released(a) - before <> 1 THEN RAISE EXCEPTION 'FALHA 3: esperado 1 evento token_released em A'; END IF;
  SELECT count(*) INTO n FROM public.dose_critical_events
   WHERE user_id = a AND event = 'token_released'
     AND (detail::text LIKE '%T136%' OR detail::text LIKE '%' || pg_temp.u(2)::text || '%'
          OR detail->>'reason' IS DISTINCT FROM 'token_reclaimed_denied' OR platform <> 'server'
          OR dose_instance_id IS NOT NULL);
  IF n <> 0 THEN RAISE EXCEPTION 'FALHA 3: trilha com token, id de B ou forma errada (%)', n; END IF;
END $$;

-- ═══ Bloco 4 — PO-136-3 (Live Activity) ════════════════════════════════════════
DO $$
DECLARE a uuid := pg_temp.u(1); b uuid := pg_temp.u(2); n int; before int := pg_temp.released(pg_temp.u(1));
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM pg_temp.as_user(1);
  PERFORM public.upsert_notification_device('apns_liveactivity', 'T136:LA1', 'ios', 'native', 'x', '136:F3', '0.35.0');
  PERFORM pg_temp.as_user(2);
  PERFORM public.upsert_notification_device('apns_liveactivity', 'T136:LA1', 'ios', 'native', 'x', '136:F3', '0.35.0');
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO n FROM public.notification_devices
   WHERE provider = 'apns_liveactivity' AND push_token = 'T136:LA1' AND is_active AND user_id <> b;
  IF n <> 0 THEN RAISE EXCEPTION 'FALHA 4: LA com permissão segue ativa p/ outra conta'; END IF;

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM pg_temp.as_user(1);
  PERFORM public.upsert_notification_device('apns_liveactivity', 'T136:LA2', 'ios', 'native', 'x', '136:F3', '0.35.0');
  PERFORM pg_temp.as_user(2);
  PERFORM public.release_notification_device('apns_liveactivity', 'T136:LA2');
  EXECUTE 'RESET ROLE';
  SELECT count(*) INTO n FROM public.notification_devices
   WHERE provider = 'apns_liveactivity' AND push_token = 'T136:LA2' AND is_active;
  IF n <> 0 THEN RAISE EXCEPTION 'FALHA 4: LA segue ativa após release'; END IF;
  IF pg_temp.released(a) - before <> 1 THEN RAISE EXCEPTION 'FALHA 4: esperado 1 evento (LA)'; END IF;
END $$;

-- ═══ Bloco 5 — PO-SEC-2 (titular reativa a mesma linha) ══════════════════════════
DO $$
DECLARE a uuid := pg_temp.u(1); id_before uuid; id_after uuid; act boolean; owner uuid;
BEGIN
  SELECT id INTO id_before FROM public.notification_devices WHERE provider = 'expo' AND push_token = 'T136:2';
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM pg_temp.as_user(1);
  PERFORM public.upsert_notification_device('expo', 'T136:2', 'android', 'native', 'x', '136:F2', '0.35.0');
  EXECUTE 'RESET ROLE';
  SELECT id, is_active, user_id INTO id_after, act, owner
    FROM public.notification_devices WHERE provider = 'expo' AND push_token = 'T136:2';
  IF id_after IS DISTINCT FROM id_before THEN RAISE EXCEPTION 'FALHA 5: linha nova em vez da mesma'; END IF;
  IF NOT act OR owner <> a THEN RAISE EXCEPTION 'FALHA 5: linha não reativou para A'; END IF;
END $$;

-- ═══ Bloco 6 — F3: sem oráculo, sem evento extra ═════════════════════════════════
DO $$
DECLARE a uuid := pg_temp.u(1); b uuid := pg_temp.u(2); ea int := pg_temp.released(pg_temp.u(1));
        eb int := pg_temp.released(pg_temp.u(2)); n int;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM pg_temp.as_user(2);
  -- inexistente
  PERFORM public.release_notification_device('expo', 'T136:nao-existe');
  -- vazio / NULL / provider inválido
  PERFORM public.release_notification_device('expo', '');
  PERFORM public.release_notification_device('expo', NULL);
  PERFORM public.release_notification_device('webpush', 'T136:1');
  PERFORM public.release_notification_device(NULL, 'T136:1');
  -- próprio (T136:1 é de B desde o bloco 2)
  PERFORM public.release_notification_device('expo', 'T136:1');
  -- já inativo (LA2 desativada no bloco 4)
  PERFORM public.release_notification_device('apns_liveactivity', 'T136:LA2');
  EXECUTE 'RESET ROLE';
  IF pg_temp.released(a) <> ea OR pg_temp.released(b) <> eb THEN
    RAISE EXCEPTION 'FALHA 6: evento extra (próprio/inexistente/inativo)';
  END IF;
  SELECT count(*) INTO n FROM public.notification_devices WHERE provider = 'expo' AND push_token = 'T136:1' AND is_active;
  IF n <> 0 THEN RAISE EXCEPTION 'FALHA 6: token próprio não foi desativado'; END IF;
END $$;

-- ═══ Bloco 7 — definição ═══════════════════════════════════════════════════════
DO $$
DECLARE def text := pg_get_functiondef('public.release_notification_device(text,text)'::regprocedure);
        ret text;
BEGIN
  IF def NOT LIKE '%SET search_path TO ''''%' THEN RAISE EXCEPTION 'FALHA 7: search_path não fixado'; END IF;
  IF def NOT LIKE '%SECURITY DEFINER%' THEN RAISE EXCEPTION 'FALHA 7: não é SECURITY DEFINER'; END IF;
  SELECT format_type(prorettype, NULL) INTO ret FROM pg_proc
   WHERE oid = 'public.release_notification_device(text,text)'::regprocedure;
  IF ret <> 'void' THEN RAISE EXCEPTION 'FALHA 7: retorno % (esperado void)', ret; END IF;
END $$;

DO $$ BEGIN RAISE EXCEPTION 'TESTE 136 OK'; END $$;
