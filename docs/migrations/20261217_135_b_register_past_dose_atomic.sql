-- 20261217_135_b_register_past_dose_atomic.sql — spec 135 · fatia B
--
-- Registro de dose já passada (hoje, ou ontem quando o tratamento começou ontem), informada logo ao criar o
-- tratamento ("Já tomou?").
-- Nunca consome estoque: o saldo que a pessoa lança no cadastro já vem sem essa dose.
-- Exclusão/undo dessa dose não repõe nada sozinho: `restore_stock_for_log` devolve só o que está em
-- `stock_consumptions`, e esta função não grava consumo.
--
-- Superfície mínima: recebe só dono + ocorrência. Tratamento, remédio, dose e horário saem da
-- própria linha de `dose_instances` (fato agendado — R-299), nunca do cliente.
-- Travas no servidor:
--   - ocorrência do próprio dono e `pending` (transição atômica no UPDATE … RETURNING);
--   - horário já passado e dentro das últimas 48h (ontem visto hoje; não é porta para lançar histórico sem estoque).
-- Mesma defesa de papel de `register_dose_atomic` (anon barrado; authenticated só para si).

BEGIN;

CREATE OR REPLACE FUNCTION public.register_past_dose_atomic(
  p_user_id uuid,
  p_dose_instance_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_log_id uuid;
  v_protocol_id uuid;
  v_medicine_id uuid;
  v_scheduled_for timestamptz;
  v_expected numeric;
BEGIN
  -- Allowlist fechada: só service_role, ou authenticated com sub igual ao dono. Papel/sub ausente (NULL) bloqueia.
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND (auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id) THEN
    RAISE EXCEPTION 'Acesso não autorizado';
  END IF;

  IF p_user_id IS NULL OR p_dose_instance_id IS NULL THEN
    RAISE EXCEPTION 'Ocorrência já registrada ou indisponível' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.dose_instances
     SET status = 'taken'
   WHERE id = p_dose_instance_id
     AND user_id = p_user_id
     AND status = 'pending'
     AND scheduled_for <= now()
     AND scheduled_for > now() - interval '48 hours'
     AND expected_dose > 0
  RETURNING protocol_id, medicine_id, scheduled_for, expected_dose
       INTO v_protocol_id, v_medicine_id, v_scheduled_for, v_expected;

  IF v_medicine_id IS NULL THEN
    RAISE EXCEPTION 'Ocorrência já registrada ou indisponível' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.medicine_logs (
    user_id, protocol_id, medicine_id, taken_at, quantity_taken, notes, dose_instance_id
  )
  VALUES (
    p_user_id, v_protocol_id, v_medicine_id, v_scheduled_for, v_expected, NULL, p_dose_instance_id
  )
  RETURNING id INTO v_log_id;

  UPDATE public.dose_instances SET medicine_log_id = v_log_id WHERE id = p_dose_instance_id;

  RETURN jsonb_build_object(
    'id', v_log_id,
    'user_id', p_user_id,
    'protocol_id', v_protocol_id,
    'medicine_id', v_medicine_id,
    'taken_at', to_char(v_scheduled_for AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'quantity_taken', v_expected,
    'notes', NULL,
    'dose_instance_id', p_dose_instance_id,
    'injection_site', NULL
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.register_past_dose_atomic(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_past_dose_atomic(uuid, uuid) TO authenticated, service_role;

COMMIT;
