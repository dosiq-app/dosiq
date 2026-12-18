-- 20261216_135_b_dose_instances_reference_ownership.test.sql — spec 135 · fatia B (PO-SEC-135-3)
--
-- Rodar após aplicar a migração. O RAISE final aborta com 'TESTE 135 B OK' — nada persiste.
-- Conta A e conta B = dois donos distintos que têm protocolo + medicine_log no banco.
--
--   1. insert com protocol_id de B            ⇒ 42501
--   2. insert com medicine_id de B            ⇒ 42501
--   3. update trocando medicine_log_id p/ B   ⇒ 42501
--   4. insert legítimo (referências de A)     ⇒ ok

CREATE TEMP TABLE t135b ON COMMIT DROP AS
WITH owners AS (
  SELECT p.user_id, min(p.id::text)::uuid AS protocol_id, min(p.medicine_id::text)::uuid AS medicine_id,
         (SELECT min(l.id::text)::uuid FROM public.medicine_logs l WHERE l.user_id = p.user_id) AS log_id,
         (SELECT min(d.id::text)::uuid FROM public.dose_instances d WHERE d.user_id = p.user_id) AS instance_id
  FROM public.protocols p
  GROUP BY p.user_id
)
SELECT a.user_id AS a_uid, a.protocol_id AS a_protocol, a.medicine_id AS a_medicine, a.instance_id AS a_instance,
       b.protocol_id AS b_protocol, b.medicine_id AS b_medicine, b.log_id AS b_log
FROM owners a JOIN owners b ON b.user_id <> a.user_id
WHERE a.instance_id IS NOT NULL AND b.log_id IS NOT NULL
LIMIT 1;
GRANT SELECT ON t135b TO authenticated;

CREATE FUNCTION pg_temp.as_a(stmt text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE uid uuid := (SELECT a_uid FROM t135b);
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    EXECUTE stmt;
    EXECUTE 'RESET ROLE';
    RETURN 'ok';
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    RETURN 'blocked';
  END;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_a(text) TO authenticated;

DO $$
DECLARE t t135b%ROWTYPE; r text; tol int;
BEGIN
  SELECT * INTO t FROM t135b;
  IF t.a_uid IS NULL THEN RAISE EXCEPTION 'FALHA 0: sem par de contas no banco'; END IF;

  r := pg_temp.as_a(format($q$INSERT INTO public.dose_instances (user_id, protocol_id, medicine_id, scheduled_for, expected_dose, status)
       VALUES (%L, %L, %L, '2099-01-01T08:00:00Z', 1, 'pending')$q$, t.a_uid, t.b_protocol, t.a_medicine));
  IF r <> 'blocked' THEN RAISE EXCEPTION 'FALHA 1: insert com protocol_id alheio passou'; END IF;

  r := pg_temp.as_a(format($q$INSERT INTO public.dose_instances (user_id, protocol_id, medicine_id, scheduled_for, expected_dose, status)
       VALUES (%L, %L, %L, '2099-01-01T09:00:00Z', 1, 'pending')$q$, t.a_uid, t.a_protocol, t.b_medicine));
  IF r <> 'blocked' THEN RAISE EXCEPTION 'FALHA 2: insert com medicine_id alheio passou'; END IF;

  r := pg_temp.as_a(format($q$UPDATE public.dose_instances SET medicine_log_id = %L WHERE id = %L$q$, t.b_log, t.a_instance));
  IF r <> 'blocked' THEN RAISE EXCEPTION 'FALHA 3: update com medicine_log_id alheio passou'; END IF;

  r := pg_temp.as_a(format($q$INSERT INTO public.dose_instances (user_id, protocol_id, medicine_id, scheduled_for, expected_dose, status)
       VALUES (%L, %L, %L, '2099-01-01T10:00:00Z', 1, 'pending')$q$, t.a_uid, t.a_protocol, t.a_medicine));
  IF r <> 'ok' THEN RAISE EXCEPTION 'FALHA 4: insert legítimo barrado'; END IF;

  -- 5: UPDATE legítimo do dono (referências próprias) passa e grava — a policy filtra em silêncio, então confere a linha.
  SELECT tolerance_minutes INTO tol FROM public.dose_instances WHERE id = t.a_instance;
  r := pg_temp.as_a(format($q$UPDATE public.dose_instances SET tolerance_minutes = %s WHERE id = %L$q$, coalesce(tol, 0) + 1, t.a_instance));
  IF r <> 'ok' THEN RAISE EXCEPTION 'FALHA 5: update legítimo barrado'; END IF;
  IF (SELECT tolerance_minutes FROM public.dose_instances WHERE id = t.a_instance) IS DISTINCT FROM coalesce(tol, 0) + 1 THEN
    RAISE EXCEPTION 'FALHA 5: update legítimo não gravou';
  END IF;

  RAISE EXCEPTION 'TESTE 135 B OK';
END $$;
