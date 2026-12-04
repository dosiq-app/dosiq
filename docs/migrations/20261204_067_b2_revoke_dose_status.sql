-- 20261204_067_b2_revoke_dose_status.sql — spec 067 / Fatia B2 (ADR-092, FR-029)
--
-- A guarda de janela de `dose_instances.status` deixa de ser convenção e vira privilégio:
-- `authenticated` perde UPDATE em `status`; toda transição passa pelas RPCs SECURITY DEFINER
-- (register_dose_atomic, skip_dose_atomic, set_protocol_dose_state_atomic, delete_dose_log_atomic,
-- confirm_titration_switch). service_role (cron, bot) não é afetado.
--
-- PostgreSQL NÃO subtrai coluna de um GRANT de tabela: `REVOKE UPDATE (status)` sobre um
-- `GRANT UPDATE ON TABLE` é no-op silencioso. Derruba-se o grant de tabela e reconcede-se coluna a
-- coluna — as 16 colunas restantes (lista verificada contra information_schema em prod).
--
-- Pré-condição: piso da frota com cliente de gate = 0.34.0 (app_version_gate ativo nas duas
-- plataformas); nenhum caminho de cliente nessa versão escreve `status` fora das RPCs.
--
-- Rollback:
--   GRANT UPDATE ON public.dose_instances TO authenticated;

BEGIN;

REVOKE UPDATE ON public.dose_instances FROM authenticated;

GRANT UPDATE (
  id,
  user_id,
  protocol_id,
  medicine_id,
  medicine_log_id,
  scheduled_for,
  expected_dose,
  tolerance_minutes,
  early_window_minutes,
  critical_alarm,
  snoozed_until,
  notified_at,
  created_at,
  la_push_token,
  la_push_state,
  la_push_started_at
) ON public.dose_instances TO authenticated;

-- Coluna nova em dose_instances não nasce gravável pelo cliente: este bloco falha se a lista acima
-- divergir do schema (coluna sem grant que não seja `status`).
DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(column_name, ', ') INTO v_missing
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'dose_instances'
     AND column_name <> 'status'
     AND NOT has_column_privilege('authenticated', 'public.dose_instances', column_name, 'UPDATE');
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION '067 B2: colunas sem UPDATE para authenticated: %', v_missing;
  END IF;
  IF has_column_privilege('authenticated', 'public.dose_instances', 'status', 'UPDATE') THEN
    RAISE EXCEPTION '067 B2: authenticated ainda tem UPDATE(status)';
  END IF;
END $$;

COMMIT;
