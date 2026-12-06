-- 20261206_138_a_dlq_identity_privilege.test.sql — spec 138 / Fatia A (PO-138-3, PO-SEC-138-2)
--
-- Rodar após aplicar a migração. O RAISE final aborta com 'TESTE 138 A OK' — nada persiste.
--
--   1. Duas falhas do MESMO correlation_id com assuntos distintos ⇒ 2 linhas.
--   2. Mesma identidade de novo ⇒ 23505 (o upsert do servidor vira update, não linha nova).
--   3. Como `authenticated` (dono): SELECT da própria linha = 1; da alheia = 0.
--   4. Como `authenticated`: INSERT / UPDATE / DELETE ⇒ 42501.

DO $$
DECLARE
  v_user_a uuid;
  v_user_b uuid;
  v_corr   uuid := gen_random_uuid();
  v_row_a  uuid;
  v_row_b  uuid;
  v_n      int;
BEGIN
  SELECT id INTO v_user_a FROM auth.users ORDER BY created_at LIMIT 1;
  SELECT id INTO v_user_b FROM auth.users WHERE id <> v_user_a ORDER BY created_at LIMIT 1;
  IF v_user_a IS NULL OR v_user_b IS NULL THEN
    RAISE EXCEPTION 'FALHA setup: precisa de 2 usuárias em auth.users';
  END IF;

  -- 1
  INSERT INTO public.failed_notification_queue (user_id, correlation_id, notification_type, notification_payload, subject_key, status)
  VALUES (v_user_a, v_corr, 'stock_alert', '{}'::jsonb, 'med:losartana', 'pending')
  RETURNING id INTO v_row_a;
  INSERT INTO public.failed_notification_queue (user_id, correlation_id, notification_type, notification_payload, subject_key, status)
  VALUES (v_user_a, v_corr, 'stock_alert', '{}'::jsonb, 'med:metformina', 'pending');
  INSERT INTO public.failed_notification_queue (user_id, correlation_id, notification_type, notification_payload, subject_key, status)
  VALUES (v_user_b, v_corr, 'stock_alert', '{}'::jsonb, 'med:losartana', 'pending')
  RETURNING id INTO v_row_b;
  SELECT count(*) INTO v_n FROM public.failed_notification_queue WHERE correlation_id = v_corr;
  IF v_n <> 3 THEN RAISE EXCEPTION 'FALHA 1: esperado 3 linhas por correlation_id, veio %', v_n; END IF;

  -- 2
  BEGIN
    INSERT INTO public.failed_notification_queue (user_id, correlation_id, notification_type, notification_payload, subject_key, status)
    VALUES (v_user_a, v_corr, 'stock_alert', '{}'::jsonb, 'med:losartana', 'pending');
    RAISE EXCEPTION 'FALHA 2: identidade duplicada passou';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  -- 3
  SELECT count(*) INTO v_n FROM public.failed_notification_queue WHERE id = v_row_a;
  IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA 3a: dona não lê a própria linha (%)', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.failed_notification_queue WHERE id = v_row_b;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FALHA 3b: lê linha alheia (%)', v_n; END IF;

  -- 4
  BEGIN
    INSERT INTO public.failed_notification_queue (user_id, correlation_id, notification_type, notification_payload)
    VALUES (v_user_a, gen_random_uuid(), 'dose_reminder', '{"title":"forjado"}'::jsonb);
    RAISE EXCEPTION 'FALHA 4a: INSERT passou';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    UPDATE public.failed_notification_queue SET status = 'pending' WHERE id = v_row_a;
    RAISE EXCEPTION 'FALHA 4b: UPDATE passou';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    DELETE FROM public.failed_notification_queue WHERE id = v_row_a;
    RAISE EXCEPTION 'FALHA 4c: DELETE passou';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  RESET ROLE;
  RAISE EXCEPTION 'TESTE 138 A OK';
END $$;
