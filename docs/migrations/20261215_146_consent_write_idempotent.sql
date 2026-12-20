-- 20261215_146_consent_write_idempotent.sql — Escrita idempotente de consentimento e trilha só-acréscimo (ADR-145).
--
-- Invariantes de domínio:
--   1. `public.consent_write` serializa a escrita por (titular, tipo) com `pg_advisory_xact_lock`
--      para eliminar corrida check-then-insert em logins ou retries simultâneos.
--   2. A idempotência compara o último ato do titular (`action IN ('granted', 'revoked')` +
--      `policy_version`), sem janela de tempo: repetição retorna o `id` existente; troca de ação
--      (`granted → revoked → granted`) ou nova versão da política grava novo evento.
--   3. No caminho no-op, o estado derivado em `public.user_settings` só é reparado onde diverge,
--      preservando sempre a data do evento existente (`COALESCE`) e nunca usando `now()`.
--   4. `public.consent_log` é só-acréscimo no banco: `DELETE` e `UPDATE` são recusados pelo trigger
--      `trg_consent_log_append_only`, com única exceção para `user_id → NULL` da FK `ON DELETE SET NULL`
--      na exclusão de conta; `TRUNCATE` é revogado de `service_role`.

-- migration-grants: ok — função interna chamada apenas por consent_grant/consent_revoke (DEFINER, só postgres)
CREATE OR REPLACE FUNCTION public.consent_write(p_action text, p_consent_type text, p_platform text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_policy_version text;
  v_last_id uuid;
  v_last_action text;
  v_last_version text;
  v_last_created_at timestamptz;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF p_action IS NULL OR p_action NOT IN ('granted', 'revoked') THEN RAISE EXCEPTION 'consent_action_not_allowed'; END IF;
  IF p_consent_type IS NULL OR p_consent_type NOT IN ('health_data', 'terms_privacy', 'international_transfer') THEN RAISE EXCEPTION 'consent_type_invalid'; END IF;
  IF p_platform IS NULL OR p_platform NOT IN ('web', 'mobile', 'server') THEN RAISE EXCEPTION 'consent_platform_invalid'; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(146, pg_catalog.hashtext(v_uid::text || ':' || p_consent_type));

  SELECT p.version INTO v_policy_version FROM public.consent_policy p WHERE p.id = 1;
  IF v_policy_version IS NULL THEN RAISE EXCEPTION 'consent_policy_version_missing'; END IF;

  SELECT c.id, c.action, c.policy_version, c.created_at
    INTO v_last_id, v_last_action, v_last_version, v_last_created_at
    FROM public.consent_log c
   WHERE c.user_id = v_uid
     AND c.consent_type = p_consent_type
     AND c.action IN ('granted', 'revoked')
   ORDER BY c.seq DESC
   LIMIT 1;

  IF v_last_id IS NOT NULL
     AND v_last_action = p_action
     AND v_last_version = v_policy_version THEN
    IF p_consent_type = 'health_data' THEN
      IF p_action = 'revoked' THEN
        INSERT INTO public.user_settings (user_id, consent_revoked_at)
        VALUES (v_uid, v_last_created_at)
        ON CONFLICT (user_id) DO UPDATE
          SET consent_revoked_at = COALESCE(public.user_settings.consent_revoked_at, v_last_created_at)
        WHERE public.user_settings.consent_revoked_at IS NULL;
      ELSE
        INSERT INTO public.user_settings (user_id, consent_revoked_at)
        VALUES (v_uid, NULL)
        ON CONFLICT (user_id) DO UPDATE
          SET consent_revoked_at = NULL
        WHERE public.user_settings.consent_revoked_at IS NOT NULL;
      END IF;
    ELSIF p_consent_type = 'international_transfer' THEN
      IF p_action = 'granted' THEN
        INSERT INTO public.user_settings (user_id, international_transfer_granted_at)
        VALUES (v_uid, v_last_created_at)
        ON CONFLICT (user_id) DO UPDATE
          SET international_transfer_granted_at = COALESCE(public.user_settings.international_transfer_granted_at, v_last_created_at)
        WHERE public.user_settings.international_transfer_granted_at IS NULL;
      ELSE
        INSERT INTO public.user_settings (user_id, international_transfer_granted_at)
        VALUES (v_uid, NULL)
        ON CONFLICT (user_id) DO UPDATE
          SET international_transfer_granted_at = NULL
        WHERE public.user_settings.international_transfer_granted_at IS NOT NULL;
      END IF;
    END IF;

    RETURN v_last_id;
  END IF;

  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_uid;
  IF v_email IS NULL THEN RAISE EXCEPTION 'consent_subject_email_missing'; END IF;

  INSERT INTO public.consent_log (user_id, subject_hash, consent_type, action, policy_version, platform)
  VALUES (v_uid, public.consent_subject_hash(v_email), p_consent_type, p_action, v_policy_version, p_platform)
  RETURNING id INTO v_id;

  IF p_consent_type = 'health_data' THEN
    INSERT INTO public.user_settings (user_id, consent_revoked_at)
    VALUES (v_uid, CASE WHEN p_action = 'revoked' THEN now() ELSE NULL END)
    ON CONFLICT (user_id) DO UPDATE
      SET consent_revoked_at = CASE WHEN p_action = 'revoked' THEN now() ELSE NULL END;
  END IF;

  IF p_consent_type = 'international_transfer' THEN
    INSERT INTO public.user_settings (user_id, international_transfer_granted_at)
    VALUES (v_uid, CASE WHEN p_action = 'granted' THEN now() ELSE NULL END)
    ON CONFLICT (user_id) DO UPDATE
      SET international_transfer_granted_at = CASE WHEN p_action = 'granted' THEN now() ELSE NULL END;
  END IF;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.consent_write(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.consent_grant(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.consent_revoke(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consent_grant(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.consent_revoke(text, text) TO authenticated, service_role;

-- migration-grants: ok — função de trigger: o Postgres não confere EXECUTE de quem dispara UPDATE/DELETE
CREATE OR REPLACE FUNCTION public.guard_consent_log_append_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_old public.consent_log;
  v_new public.consent_log;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'consent_log_append_only';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_old := OLD;
    v_new := NEW;
    v_old.user_id := NULL;
    v_new.user_id := NULL;

    IF OLD.user_id IS NOT NULL
       AND NEW.user_id IS NULL
       AND (v_new IS NOT DISTINCT FROM v_old) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'consent_log_append_only';
  END IF;

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_consent_log_append_only() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_consent_log_append_only ON public.consent_log;
CREATE TRIGGER trg_consent_log_append_only
  BEFORE UPDATE OR DELETE ON public.consent_log
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_consent_log_append_only();

REVOKE TRUNCATE ON TABLE public.consent_log FROM service_role;
