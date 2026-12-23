-- Índice por data de criação em notification_log (DOSIQ-SERVER-G).
--
-- As leituras por janela de `created_at` varriam a tabela inteira: os índices de data existentes
-- são por `sent_at` e `(status, sent_at)`. Consumidores:
--   server/notifications/receipts/checkExpoReceipts.ts   janela de 1 h, ORDER BY created_at, id
--   server/observability/criticalDeliveryAudit.ts        janela da apuração diária
--   server/services/notificationDeduplicator.ts          limpeza `created_at < limite`
-- `id` entra como desempate para a ordenação paginada sair direto do índice.
--
-- Medido em prod em 2026-12-23 (somente leitura): ~20,7 mil linhas, 16 MB, Seq Scan de 1,7 s para
-- devolver 147 linhas de uma janela de 24 h.
--
-- R-270 — Failure Modes:
--   created_at NULL (coluna aceita)  → fica fora do intervalo com ou sem índice; resultado igual.
--   reaplicação                      → IF NOT EXISTS; segunda execução é no-op.
--   trava de escrita na criação      → sem CONCURRENTLY (apply_migration roda em transação); o
--                                      lock_timeout desiste em vez de enfileirar envios atrás dele.
--                                      Em prod, aplicar fora do minuto cheio.
--   custo de escrita                 → um índice btree a mais por INSERT.
--
-- Sem objeto novo exposto na API: não há GRANT nem RLS a declarar.
-- Aplicação: dosiq-qa e prod em 2026-12-23 (CON-044). Mesma consulta em prod depois: Index Scan, 0,24 ms.
-- Rollback: DROP INDEX IF EXISTS public.idx_notification_log_created_at_id;

SET LOCAL lock_timeout = '3s';

CREATE INDEX IF NOT EXISTS idx_notification_log_created_at_id
  ON public.notification_log (created_at, id);
