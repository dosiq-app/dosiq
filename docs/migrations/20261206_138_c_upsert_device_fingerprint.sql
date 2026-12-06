-- 20261206_138_c_upsert_device_fingerprint.sql — spec 138 · Fatia C (FR-008 · PO-138-10 · PO-SEC-138-1)
--
-- OBJETIVO
--   Cada reinstalação gera token novo e `install_id` novo (o id gira por sessão — ADR-108 S-4). O
--   fallback por fingerprint da 095 FR-009 só alcançava linhas SEM `install_id`, então o token da
--   instalação morta seguia ativo na mesma conta e continuava recebendo push. Emenda (D-5, PO
--   2026-12-06): o registro desativa os tokens ativos anteriores da MESMA conta e do MESMO canal com
--   o mesmo `device_fingerprint`, tenham ou não `install_id`.
--
-- O QUE NÃO MUDA
--   - Escopo `user_id = auth.uid()`: fingerprint colide entre pessoas (mesmo modelo/SO) e NUNCA é
--     prova entre contas (ADR-108). Fingerprint forjado só afeta a própria conta.
--   - Assinatura, retorno, ON CONFLICT, limpeza de `device_activity` (095 FR-001), grants.
--   - Fingerprint NULL ou vazio ⇒ só o casamento por `install_id` (caminho legado).
--
-- AUDIT (PO-SEC-138-1): RAISE LOG com conta, canal, contagem e motivo `fingerprint_superseded` —
-- nunca o token.
--
-- ═══════════════════════════════════════════════════════════════════════════════
-- R-270 CHANGE PREFLIGHT — Failure Modes & Degenerate Inputs
-- | Modo                              | Análise / mitigação                                       |
-- |-----------------------------------|-----------------------------------------------------------|
-- | auth.uid() NULL                   | RAISE 'not authenticated' (anon barrado também por grant)  |
-- | fingerprint NULL                  | `= NULL` nunca casa ⇒ só install_id                        |
-- | fingerprint ''                    | NULLIF ⇒ NULL ⇒ só install_id                              |
-- | outra conta, mesmo fingerprint    | `nd.user_id = v_user_id` ⇒ intacta                         |
-- | mesmo token re-registrado         | `push_token <> p_push_token` ⇒ nada desativado             |
-- | webpush                           | fora da lista de canais ⇒ intacto                          |
-- | SO atualizado (fp muda)           | não casa — falha segura; recibos (FR-009) cobrem depois    |
-- | 2 aparelhos idênticos na conta    | o mais antigo perde push até reabrir o app (aceito pelo PO) |
-- | search_path hijack                | SET search_path = '' + nomes qualificados                  |
-- | CREATE OR REPLACE e EXECUTE       | mesma assinatura preserva ACL; REVOKE/GRANT reafirmados    |
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- Aplicar via Supabase MCP (apply_migration) — QA (ikcvwxyohmntncanclze) primeiro (CON-044), depois
-- prod. Sem dependência de app: o app já envia o fingerprint.

CREATE OR REPLACE FUNCTION public.upsert_notification_device(
  p_provider text,
  p_push_token text,
  p_platform text,
  p_app_kind text,
  p_device_name text,
  p_device_fingerprint text,
  p_app_version text,
  p_native_alarm_enabled boolean DEFAULT false,
  p_install_id uuid DEFAULT NULL::uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_prev_user uuid;
  v_prev_fp text;
  v_prev_version text;
  v_fp text := NULLIF(p_device_fingerprint, '');
  v_superseded int;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  -- Lê dono/fingerprint/versão ANTES do ON CONFLICT sobrescrever; trava o token.
  SELECT nd.user_id, nd.device_fingerprint, nd.app_version
    INTO v_prev_user, v_prev_fp, v_prev_version
    FROM public.notification_devices nd
   WHERE nd.provider = p_provider AND nd.push_token = p_push_token
   FOR UPDATE;

  -- Token mudou de dono ⇒ aquela instalação saiu da conta anterior. Apaga SÓ a linha legada de
  -- atividade com o fingerprint e a versão do token; linha com install_id é apagada pelo próprio app.
  IF p_provider IN ('expo', 'apns_liveactivity')
     AND v_prev_user IS NOT NULL AND v_prev_user <> v_user_id AND v_prev_fp IS NOT NULL THEN
    DELETE FROM public.device_activity da
     WHERE da.user_id = v_prev_user
       AND da.device_fingerprint = v_prev_fp
       AND da.app_version IS NOT DISTINCT FROM v_prev_version
       AND da.install_id IS NULL;
  END IF;

  INSERT INTO public.notification_devices (
    user_id,
    provider,
    push_token,
    platform,
    app_kind,
    device_name,
    device_fingerprint,
    app_version,
    native_alarm_enabled,
    install_id,
    is_active,
    last_seen_at,
    updated_at
  ) VALUES (
    v_user_id,
    p_provider,
    p_push_token,
    p_platform,
    p_app_kind,
    p_device_name,
    p_device_fingerprint,
    p_app_version,
    p_native_alarm_enabled,
    p_install_id,
    true,
    now(),
    now()
  )
  ON CONFLICT (provider, push_token) DO UPDATE SET
    user_id              = EXCLUDED.user_id,
    platform             = EXCLUDED.platform,
    app_kind             = EXCLUDED.app_kind,
    device_name          = EXCLUDED.device_name,
    device_fingerprint   = EXCLUDED.device_fingerprint,
    app_version          = EXCLUDED.app_version,
    native_alarm_enabled = EXCLUDED.native_alarm_enabled,
    install_id           = EXCLUDED.install_id,
    is_active            = true,
    last_seen_at         = now(),
    updated_at           = now();

  -- Token novo deste aparelho torna órfãos os anteriores da mesma conta e canal: mesma instalação
  -- (install_id) ou mesmo aparelho (fingerprint), com ou sem install_id — o id gira a cada sessão e
  -- some na reinstalação, então sozinho ele não reconhece o aparelho.
  IF p_provider IN ('expo', 'apns_liveactivity') THEN
    UPDATE public.notification_devices nd SET
      is_active  = false,
      updated_at = now()
    WHERE nd.user_id = v_user_id
      AND nd.provider = p_provider
      AND nd.push_token <> p_push_token
      AND nd.is_active
      AND (
        (p_install_id IS NOT NULL AND nd.install_id = p_install_id)
        OR (v_fp IS NOT NULL AND nd.device_fingerprint = v_fp)
      );
    GET DIAGNOSTICS v_superseded = ROW_COUNT;
    IF v_superseded > 0 THEN
      RAISE LOG 'upsert_notification_device: user=% provider=% superseded=% reason=fingerprint_superseded',
        v_user_id, p_provider, v_superseded;
    END IF;
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.upsert_notification_device(text, text, text, text, text, text, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_notification_device(text, text, text, text, text, text, text, boolean, uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Verificação pós-aplicação
--   1. SELECT pg_get_functiondef('public.upsert_notification_device(text,text,text,text,text,text,text,boolean,uuid)'::regprocedure);
--      ⇒ predicado `v_fp IS NOT NULL AND nd.device_fingerprint = v_fp` sem `install_id IS NULL`
--   2. SELECT has_function_privilege('anon', 'public.upsert_notification_device(text,text,text,text,text,text,text,boolean,uuid)', 'EXECUTE');
--      ⇒ false
--   3. Rodar 20261206_138_c_upsert_device_fingerprint.test.sql e 20261005_095_install_id_device_attribution.test.sql
--
-- Rollback
--   Reaplicar a função da 095 (predicado `nd.install_id IS NULL AND nd.device_fingerprint = p_device_fingerprint`).
--   Tokens desativados não voltam sozinhos: o app reativa o próprio token no próximo registro.
