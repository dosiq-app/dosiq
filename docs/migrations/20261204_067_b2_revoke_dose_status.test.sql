-- 20261204_067_b2_revoke_dose_status.test.sql — spec 067 / B2 (PO-SEC-2)
--
-- Rodar após aplicar a migração (ou migração + este arquivo numa única execução, sem o
-- BEGIN/COMMIT dela). O RAISE final aborta com 'TESTE 067 B2 OK' — nada persiste.
--
-- Blocos (como `authenticated`, com request.jwt.claims do dono da linha — auth.uid() real):
--   1. UPDATE de `status` ⇒ 42501
--   2. UPDATE de `la_push_token` ⇒ permitido (1 linha)
--   3. UPDATE de `snoozed_until` ⇒ permitido (1 linha)

DO $$
DECLARE
  v_id   uuid;
  v_user uuid;
  v_n    int;
BEGIN
  SELECT id, user_id INTO v_id, v_user FROM public.dose_instances ORDER BY created_at DESC LIMIT 1;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'FALHA setup: nenhuma dose_instance para testar';
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  -- 1
  BEGIN
    UPDATE public.dose_instances SET status = status WHERE id = v_id;
    RAISE EXCEPTION 'FALHA 1: UPDATE(status) passou';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  -- 2
  UPDATE public.dose_instances SET la_push_token = la_push_token WHERE id = v_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA 2: la_push_token afetou % linhas', v_n; END IF;

  -- 3
  UPDATE public.dose_instances SET snoozed_until = snoozed_until WHERE id = v_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'FALHA 3: snoozed_until afetou % linhas', v_n; END IF;

  RESET ROLE;
  RAISE EXCEPTION 'TESTE 067 B2 OK';
END $$;
