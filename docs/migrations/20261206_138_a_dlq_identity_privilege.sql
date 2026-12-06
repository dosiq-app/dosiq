-- 20261206_138_a_dlq_identity_privilege.sql — spec 138 / Fatia A (FR-002, FR-003, FR-011; ADR-136)
--
-- 1. Identidade da linha da DLQ = correlation_id + user_id + notification_type + subject_key.
--    O UNIQUE só por correlation_id colapsava duas falhas do mesmo disparo (a outbox usa um
--    correlationId por ciclo) numa linha — a 2ª sobrescrevia a 1ª pelo upsert.
--    A unicidade antiga é CONSTRAINT (não índice solto): sai por DROP CONSTRAINT.
-- 2. `idx_failed_notif_unique_pending (user_id, protocol_id, notification_type) WHERE pending`
--    sai: com a identidade nova, a 2ª falha do mesmo lembrete (outro disparo) colidiria nele e o
--    upsert falharia com 23505, perdendo a linha. A duplicata velha é descartada pela validade
--    por tipo no reenvio.
-- 3. `error_message` passa a ser o erro de ENTRADA (imutável); o último erro de reenvio vai para
--    `last_error_message`.
-- 4. Cliente só LÊ a DLQ: `authenticated` perde INSERT/UPDATE/DELETE; a policy `ALL` vira `SELECT`
--    da própria linha. Escrita é exclusiva do servidor (service_role).
--
-- Linhas existentes: subject_key = '' ⇒ a constraint nova é superconjunto da antiga, nenhuma violação.
--
-- Ordem de deploy: QA (migração + código) → prod junto do merge. O código antigo faz upsert com
-- onConflict 'correlation_id' e quebra sem a constraint antiga; o reenvio só roda às 11:00.
--
-- Rollback:
--   ALTER TABLE public.failed_notification_queue DROP CONSTRAINT uq_failed_notification_queue_identity;
--   ALTER TABLE public.failed_notification_queue ADD CONSTRAINT uq_failed_notification_queue_correlation_id UNIQUE (correlation_id);
--     (falha se já houver 2 linhas por correlation_id — apagar as duplicatas antes)
--   CREATE UNIQUE INDEX idx_failed_notif_unique_pending ON public.failed_notification_queue
--     (user_id, protocol_id, notification_type) WHERE status = 'pending';
--   GRANT INSERT, UPDATE, DELETE ON public.failed_notification_queue TO authenticated;
--   DROP POLICY "Users read own failed notifications" ON public.failed_notification_queue;
--   CREATE POLICY "Users can only see their own failed notifications" ON public.failed_notification_queue
--     FOR ALL USING (user_id = auth.uid());
--   ALTER TABLE public.failed_notification_queue DROP COLUMN subject_key, DROP COLUMN last_error_message;

BEGIN;

ALTER TABLE public.failed_notification_queue
  ADD COLUMN IF NOT EXISTS subject_key text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_error_message text;

ALTER TABLE public.failed_notification_queue
  DROP CONSTRAINT IF EXISTS uq_failed_notification_queue_correlation_id;

ALTER TABLE public.failed_notification_queue
  ADD CONSTRAINT uq_failed_notification_queue_identity
  UNIQUE (correlation_id, user_id, notification_type, subject_key);

DROP INDEX IF EXISTS public.idx_failed_notif_unique_pending;

REVOKE INSERT, UPDATE, DELETE ON public.failed_notification_queue FROM authenticated;
REVOKE ALL ON public.failed_notification_queue FROM anon;
GRANT SELECT ON public.failed_notification_queue TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.failed_notification_queue TO service_role;

DROP POLICY IF EXISTS "Users can only see their own failed notifications" ON public.failed_notification_queue;
CREATE POLICY "Users read own failed notifications" ON public.failed_notification_queue
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DO $$
BEGIN
  IF has_table_privilege('authenticated', 'public.failed_notification_queue', 'INSERT')
     OR has_table_privilege('authenticated', 'public.failed_notification_queue', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.failed_notification_queue', 'DELETE') THEN
    RAISE EXCEPTION '138 A: authenticated ainda escreve na DLQ';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.failed_notification_queue', 'SELECT') THEN
    RAISE EXCEPTION '138 A: authenticated perdeu SELECT na DLQ';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.failed_notification_queue'::regclass
       AND conname = 'uq_failed_notification_queue_identity'
  ) THEN
    RAISE EXCEPTION '138 A: constraint de identidade ausente';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_failed_notif_unique_pending') THEN
    RAISE EXCEPTION '138 A: idx_failed_notif_unique_pending ainda existe';
  END IF;
END $$;

COMMIT;
