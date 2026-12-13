-- 20261212_139_b_user_settings_timezone_guard.sql — spec 139 · Fatia B (RC-SEC S-D1 · PO-SEC-3)
--
-- `user_settings.timezone` é texto livre gravado pelo próprio cliente (RLS só confere posse). Um
-- valor que o Intl do Node não reconhece fazia o cálculo de hora local lançar RangeError no cron.
-- O server já cai em São Paulo (`resolveUserTimezone`); este trigger fecha a porta na origem:
-- só entra nome IANA conhecido pelo Postgres, até 64 caracteres, fora da árvore `posix/`
-- (o Postgres aceita, o ICU do runtime nem sempre). NULL continua aceito (coluna nullable, legado;
-- o app e o server tratam como São Paulo).
--
-- Pré-condição verificada em prod (só leitura, 2026-12-12): 149 linhas, 0 inválidas, 0 nulas.
-- A guarda abaixo ABORTA a migração se aparecer inválido entre a contagem e a aplicação — nada de
-- normalizar em silêncio o dado de quem quer que seja.
--
-- INVOKER (default) + search_path vazio: a função só lê catálogo, não precisa de privilégio.

DO $$
DECLARE bad int;
BEGIN
  SELECT count(*) INTO bad
    FROM public.user_settings s
   WHERE s.timezone IS NOT NULL
     AND (length(s.timezone) > 64
          OR s.timezone LIKE 'posix/%'
          OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = s.timezone));
  IF bad > 0 THEN
    RAISE EXCEPTION '139_b: % linha(s) com timezone inválido — corrigir antes de aplicar', bad;
  END IF;
END $$;

-- migration-grants: ok — função de trigger: o Postgres não confere EXECUTE de quem dispara o
-- INSERT/UPDATE, então nenhum papel de cliente precisa dela.
CREATE OR REPLACE FUNCTION public.guard_user_settings_timezone()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.timezone IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.timezone IS NOT DISTINCT FROM OLD.timezone THEN
      RETURN NEW;
    END IF;
  END IF;
  IF length(NEW.timezone) > 64
     OR NEW.timezone LIKE 'posix/%'
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = NEW.timezone) THEN
    RAISE EXCEPTION 'invalid_timezone' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_user_settings_timezone() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guard_user_settings_timezone() FROM anon;

DROP TRIGGER IF EXISTS trg_user_settings_timezone_guard ON public.user_settings;
CREATE TRIGGER trg_user_settings_timezone_guard
  BEFORE INSERT OR UPDATE OF timezone ON public.user_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_user_settings_timezone();
