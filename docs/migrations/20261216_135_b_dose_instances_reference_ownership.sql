-- 20261216_135_b_dose_instances_reference_ownership.sql — spec 135 · fatia B (PO-SEC-135-3)
--
-- A policy única `dose_instances_owner` (FOR ALL) checava só `user_id = auth.uid()`: uma linha com
-- `user_id` próprio podia apontar `protocol_id`, `medicine_id` ou `medicine_log_id` de outra conta
-- (a FK aceita, e vira oráculo de existência do id alheio).
--
-- Agora: SELECT/DELETE por dono (como antes); INSERT/UPDATE exigem dono E posse das 3 referências.
-- `medicine_log_id` nulo passa. As subconsultas rodam como `authenticated`, sob a RLS de dono de
-- `protocols`/`medicines`/`medicine_logs` — linha alheia é invisível ⇒ EXISTS falso.
-- `service_role` (cron) ignora RLS; `register_dose_atomic` é SECURITY DEFINER — ambos intactos.
--
-- Pré-contagem de linhas cruzadas (QA 2026-12-16): 0/0/0 em 1991 linhas. Sem dado a reparar.
-- Grants inalterados (policy não mexe em privilégio de tabela).

BEGIN;

DROP POLICY IF EXISTS dose_instances_owner ON public.dose_instances;
DROP POLICY IF EXISTS dose_instances_owner_select ON public.dose_instances;
DROP POLICY IF EXISTS dose_instances_owner_delete ON public.dose_instances;
DROP POLICY IF EXISTS dose_instances_owner_insert ON public.dose_instances;
DROP POLICY IF EXISTS dose_instances_owner_update ON public.dose_instances;

CREATE POLICY dose_instances_owner_select ON public.dose_instances
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY dose_instances_owner_delete ON public.dose_instances
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY dose_instances_owner_insert ON public.dose_instances
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.protocols p WHERE p.id = protocol_id AND p.user_id = (SELECT auth.uid()))
    AND EXISTS (SELECT 1 FROM public.medicines m WHERE m.id = medicine_id AND m.user_id = (SELECT auth.uid()))
    AND (medicine_log_id IS NULL
         OR EXISTS (SELECT 1 FROM public.medicine_logs l WHERE l.id = medicine_log_id AND l.user_id = (SELECT auth.uid())))
  );

CREATE POLICY dose_instances_owner_update ON public.dose_instances
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.protocols p WHERE p.id = protocol_id AND p.user_id = (SELECT auth.uid()))
    AND EXISTS (SELECT 1 FROM public.medicines m WHERE m.id = medicine_id AND m.user_id = (SELECT auth.uid()))
    AND (medicine_log_id IS NULL
         OR EXISTS (SELECT 1 FROM public.medicine_logs l WHERE l.id = medicine_log_id AND l.user_id = (SELECT auth.uid())))
  );

COMMIT;
