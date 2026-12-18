-- 20261217_135_b_register_past_dose_atomic.test.sql — spec 135 · fatia B
--
-- Rodar após aplicar a migração. O RAISE final aborta com 'TESTE 135 B PAST OK' — nada persiste.
-- Conta A = dono com protocolo e estoque lançado; conta B = outro dono.
--
--   1. ocorrência pendente de hoje, já passada  ⇒ log gravado, ocorrência 'taken', saldo inalterado
--   2. mesma ocorrência de novo                 ⇒ P0001 (sem log duplicado)
--   3. ocorrência no futuro                     ⇒ P0001
--   4. ocorrência de 3 dias atrás               ⇒ P0001
--   4b. ocorrência de 30 h atrás (ontem)        ⇒ registra
--   5. conta B chamando para a ocorrência de A  ⇒ 'Acesso não autorizado'
--   5b. authenticated sem `sub` no JWT          ⇒ 'Acesso não autorizado'
--   6. delete_dose_log_atomic do log do caso 1  ⇒ saldo inalterado (nada a repor)

CREATE TEMP TABLE t135p ON COMMIT DROP AS
SELECT a.user_id AS a_uid, a.id AS a_protocol, a.medicine_id AS a_medicine,
       (SELECT b.user_id FROM public.protocols b WHERE b.user_id <> a.user_id LIMIT 1) AS b_uid
FROM public.protocols a
WHERE EXISTS (SELECT 1 FROM public.stock s WHERE s.user_id = a.user_id AND s.medicine_id = a.medicine_id AND s.quantity > 0)
LIMIT 1;
GRANT SELECT ON t135p TO authenticated;

CREATE FUNCTION pg_temp.as_user(uid uuid, stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    EXECUTE stmt INTO r;
    EXECUTE 'RESET ROLE';
    RETURN coalesce(r, 'ok');
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    RETURN 'err:' || SQLERRM;
  END;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(uuid, text) TO authenticated;

-- JWT authenticated SEM `sub`: auth.uid() = NULL.
CREATE FUNCTION pg_temp.as_no_sub(stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    EXECUTE stmt INTO r;
    EXECUTE 'RESET ROLE';
    RETURN coalesce(r, 'ok');
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    RETURN 'err:' || SQLERRM;
  END;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_no_sub(text) TO authenticated;

DO $$
DECLARE
  t t135p%ROWTYPE;
  r text;
  i_past uuid; i_future uuid; i_old uuid; i_yday uuid;
  stock_before numeric; stock_after numeric;
  v_log uuid; v_status text; n_logs int;
BEGIN
  SELECT * INTO t FROM t135p;
  IF t.a_uid IS NULL OR t.b_uid IS NULL THEN RAISE EXCEPTION 'FALHA 0: sem conta com estoque + segunda conta'; END IF;

  INSERT INTO public.dose_instances (user_id, protocol_id, medicine_id, scheduled_for, expected_dose, status)
  VALUES (t.a_uid, t.a_protocol, t.a_medicine, now() - interval '1 hour', 1, 'pending') RETURNING id INTO i_past;
  INSERT INTO public.dose_instances (user_id, protocol_id, medicine_id, scheduled_for, expected_dose, status)
  VALUES (t.a_uid, t.a_protocol, t.a_medicine, now() + interval '1 hour', 1, 'pending') RETURNING id INTO i_future;
  INSERT INTO public.dose_instances (user_id, protocol_id, medicine_id, scheduled_for, expected_dose, status)
  VALUES (t.a_uid, t.a_protocol, t.a_medicine, now() - interval '3 days', 1, 'pending') RETURNING id INTO i_old;
  INSERT INTO public.dose_instances (user_id, protocol_id, medicine_id, scheduled_for, expected_dose, status)
  VALUES (t.a_uid, t.a_protocol, t.a_medicine, now() - interval '30 hours', 1, 'pending') RETURNING id INTO i_yday;

  SELECT sum(quantity) INTO stock_before FROM public.stock WHERE user_id = t.a_uid AND medicine_id = t.a_medicine;

  -- 1
  r := pg_temp.as_user(t.a_uid, format('SELECT (public.register_past_dose_atomic(%L, %L))->>''id''', t.a_uid, i_past));
  IF r LIKE 'err:%' THEN RAISE EXCEPTION 'FALHA 1: registro legítimo falhou (%)', r; END IF;
  SELECT status, medicine_log_id INTO v_status, v_log FROM public.dose_instances WHERE id = i_past;
  IF v_status <> 'taken' OR v_log IS NULL OR v_log::text <> r THEN RAISE EXCEPTION 'FALHA 1: ocorrência não ancorada (% / %)', v_status, v_log; END IF;
  SELECT sum(quantity) INTO stock_after FROM public.stock WHERE user_id = t.a_uid AND medicine_id = t.a_medicine;
  IF stock_after <> stock_before THEN RAISE EXCEPTION 'FALHA 1: estoque mudou (% → %)', stock_before, stock_after; END IF;
  IF EXISTS (SELECT 1 FROM public.stock_consumptions WHERE medicine_log_id = v_log) THEN RAISE EXCEPTION 'FALHA 1: gravou consumo'; END IF;

  -- 2
  r := pg_temp.as_user(t.a_uid, format('SELECT (public.register_past_dose_atomic(%L, %L))->>''id''', t.a_uid, i_past));
  IF r NOT LIKE 'err:Ocorrência já registrada%' THEN RAISE EXCEPTION 'FALHA 2: repetição passou (%)', r; END IF;
  SELECT count(*) INTO n_logs FROM public.medicine_logs WHERE dose_instance_id = i_past;
  IF n_logs <> 1 THEN RAISE EXCEPTION 'FALHA 2: % logs para a ocorrência', n_logs; END IF;

  -- 3
  r := pg_temp.as_user(t.a_uid, format('SELECT (public.register_past_dose_atomic(%L, %L))->>''id''', t.a_uid, i_future));
  IF r NOT LIKE 'err:Ocorrência já registrada%' THEN RAISE EXCEPTION 'FALHA 3: futuro passou (%)', r; END IF;

  -- 4
  r := pg_temp.as_user(t.a_uid, format('SELECT (public.register_past_dose_atomic(%L, %L))->>''id''', t.a_uid, i_old));
  IF r NOT LIKE 'err:Ocorrência já registrada%' THEN RAISE EXCEPTION 'FALHA 4: 3 dias atrás passou (%)', r; END IF;

  -- 4b
  r := pg_temp.as_user(t.a_uid, format('SELECT (public.register_past_dose_atomic(%L, %L))->>''id''', t.a_uid, i_yday));
  IF r LIKE 'err:%' THEN RAISE EXCEPTION 'FALHA 4b: ontem (30 h) recusado (%)', r; END IF;

  -- 5
  r := pg_temp.as_user(t.b_uid, format('SELECT (public.register_past_dose_atomic(%L, %L))->>''id''', t.a_uid, i_future));
  IF r NOT LIKE 'err:Acesso não autorizado%' THEN RAISE EXCEPTION 'FALHA 5: outra conta passou (%)', r; END IF;

  -- 5b
  r := pg_temp.as_no_sub(format('SELECT (public.register_past_dose_atomic(%L, %L))->>''id''', t.a_uid, i_future));
  IF r NOT LIKE 'err:Acesso não autorizado%' THEN RAISE EXCEPTION 'FALHA 5b: sem sub passou (%)', r; END IF;

  -- 6
  r := pg_temp.as_user(t.a_uid, format('SELECT public.delete_dose_log_atomic(%L, %L)::text', t.a_uid, v_log));
  IF r LIKE 'err:%' THEN RAISE EXCEPTION 'FALHA 6: delete falhou (%)', r; END IF;
  SELECT sum(quantity) INTO stock_after FROM public.stock WHERE user_id = t.a_uid AND medicine_id = t.a_medicine;
  IF stock_after <> stock_before THEN RAISE EXCEPTION 'FALHA 6: delete repôs estoque (% → %)', stock_before, stock_after; END IF;

  RAISE EXCEPTION 'TESTE 135 B PAST OK';
END $$;
