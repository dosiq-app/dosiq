-- 20261202_136_release_notification_device.sql — spec 136 (T010 · PO-SEC-3/PO-SEC-4 · ADR-134)
--
-- OBJETIVO
--   O token de push sobrevive à reinstalação. Quem entra no aparelho NEGANDO a permissão não
--   reivindica o token (o upsert só roda com permissão) e recebia o push de dose da conta anterior —
--   com nome de medicamento. `release_notification_device` deixa o aparelho com sessão desativar o
--   SEU token em qualquer conta. A posse do token é a prova (mesmo critério do upsert).
--
--   1. `dose_critical_events.event` aceita `token_released` (14 → 15 valores). R-271: o mesmo
--      literal entra em `CRITICAL_AUDIT_EVENTS` (packages/core/src/schemas/criticalAuditEventSchema.ts)
--      no mesmo PR.
--   2. Função nova `public.release_notification_device(p_provider text, p_push_token text)`.
--
-- CONTRATO DA FUNÇÃO (INV-2 / INV-4 / RC-SEC F3)
--   - `RETURNS void`, mesmo retorno e mesmo erro para token inexistente, próprio e alheio: não é
--     oráculo de existência nem de dono.
--   - Sem sessão (`auth.uid()` NULL) ⇒ RAISE. `anon` e `PUBLIC` sem EXECUTE (AP-275).
--   - Linha desativada era de OUTRA conta ⇒ trilha em `dose_critical_events` com `user_id` do
--     TITULAR, `platform='server'`, `actor='user'`, `detail = {provider, reason}`. Nunca o token,
--     nunca o id de quem liberou (este só em RAISE LOG — decisão do PO, 01/12).
--   - O próximo upsert do titular com o mesmo token reativa a mesma linha (ON CONFLICT do upsert).
--
-- ═══════════════════════════════════════════════════════════════════════════════
-- R-270 CHANGE PREFLIGHT — Failure Modes & Degenerate Inputs
-- ─────────────────────────────────────────────────────────────────────────────
-- | Modo                              | Análise / mitigação                                      |
-- |-----------------------------------|----------------------------------------------------------|
-- | auth.uid() NULL                   | RAISE 'not authenticated' (anon barrado também por grant) |
-- | token NULL / ''                   | UPDATE não casa ⇒ void, sem evento                        |
-- | provider fora de expo/LA          | retorna sem efeito, mesmo retorno                         |
-- | token de outra conta              | desativa + 1 evento no titular; retorno idêntico          |
-- | token próprio                     | desativa, sem evento                                      |
-- | linha já inativa                  | `AND is_active` não casa ⇒ sem evento duplicado           |
-- | corrida com upsert do titular     | UPDATE trava a linha; vence o último commit; upsert reativa |
-- | CHECK sem o valor novo            | ALTER do CHECK vem ANTES da função, no mesmo arquivo      |
-- | linha existente viola CHECK novo  | impossível: só adiciona valor                             |
-- | search_path hijack                | SET search_path = '' + nomes qualificados                 |
-- | DROP+CREATE reabre EXECUTE        | REVOKE FROM PUBLIC, anon explícito                        |
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- Aplicar via Supabase MCP (apply_migration) — QA (ikcvwxyohmntncanclze) primeiro (CON-044), depois
-- prod, ANTES do OTA (app antigo não chama a função ⇒ ordem segura). Dry-run: conteúdo desta
-- migração + `20261202_136_release_notification_device.test.sql` numa única execução.

ALTER TABLE public.dose_critical_events
  DROP CONSTRAINT IF EXISTS dose_critical_events_event_check;

ALTER TABLE public.dose_critical_events
  ADD CONSTRAINT dose_critical_events_event_check
  CHECK (event = ANY (ARRAY[
    'alarm_scheduled'::text,
    'alarm_fired'::text,
    'alarm_suppressed'::text,
    'nag_fired'::text,
    'snoozed'::text,
    'resolved'::text,
    'push_sent'::text,
    'push_failed'::text,
    'surface_transitioned'::text,
    'push_skipped_no_token'::text,
    'token_captured'::text,
    'titration_transitioned'::text,
    'alarm_out_of_window'::text,
    'device_capability'::text,
    -- Token de push do titular desativado por outra conta que provou posse do aparelho.
    'token_released'::text
  ]));

CREATE OR REPLACE FUNCTION public.release_notification_device(p_provider text, p_push_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_owner uuid;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF p_provider IS NULL OR p_provider NOT IN ('expo', 'apns_liveactivity') THEN
    RETURN;
  END IF;

  UPDATE public.notification_devices
     SET is_active = false,
         updated_at = now()
   WHERE provider = p_provider
     AND push_token = p_push_token
     AND is_active
  RETURNING user_id INTO v_owner;

  IF v_owner IS NOT NULL AND v_owner <> v_caller THEN
    INSERT INTO public.dose_critical_events (user_id, dose_instance_id, event, platform, actor, detail)
    VALUES (
      v_owner,
      NULL,
      'token_released',
      'server',
      'user',
      jsonb_build_object('provider', p_provider, 'reason', 'token_reclaimed_denied')
    );
    RAISE LOG 'release_notification_device: owner=% caller=% provider=%', v_owner, v_caller, p_provider;
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.release_notification_device(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_notification_device(text, text) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Verificação pós-aplicação
--   1. SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='dose_critical_events_event_check';
--      ⇒ 15 valores, inclui token_released
--   2. SELECT pg_get_functiondef('public.release_notification_device(text,text)'::regprocedure);
--      ⇒ SECURITY DEFINER + SET search_path TO ''
--   3. SELECT has_function_privilege('anon', 'public.release_notification_device(text,text)', 'EXECUTE');
--      ⇒ false
--
-- Rollback
--   DROP FUNCTION public.release_notification_device(text, text);
--   DELETE FROM public.dose_critical_events WHERE event = 'token_released';
--   re-ADD do CHECK com os 14 valores (sem 'token_released')
