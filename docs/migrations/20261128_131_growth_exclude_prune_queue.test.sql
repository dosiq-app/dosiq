-- Spec 131 — prova de 20261128_131_growth_exclude_prune_queue.sql
--   PO-131-1 (fila viva fora de todos os blocos, nos dois modos) · PO-131-2 (void devolve a conta).
-- Execução: MCP execute_sql no QA `ikcvwxyohmntncanclze` DEPOIS da migração 131; termina em
--   RAISE EXCEPTION 'RESULT …' ⇒ tudo desfeito. A RPC é chamada como service_role (o papel do handler),
--   provando que o definer enxerga a fila apesar da RLS.
-- Guard (PO-131-3): rodar TAMBÉM, sem edição, 20261114_admin_growth_confirmed.test.sql (que já contém a
--   suíte de 115/118 com fixture confirmada — os .test.sql originais delas não rodam desde a 123) e
--   20261115_119_growth_probable_wedge.test.sql.
--
-- RESULTADO REGISTRADO — QA (ikcvwxyohmntncanclze), 2026-11-28:
--   vermelho (função 119, antes da migração): PO-131-1 [since=<NULL>]: total_users=8 (3 visíveis + 5 da fila)
--   migração aplicada · md5(prosrc) 6279403d0f0324c02bd51871da853eaf = corpo deste arquivo-irmão
--   verde: RESULT OK — PO-131-1 (2 modos, service_role) + PO-131-2 (void) + INV-2 (16 pré-existentes excluídos; desfeito)
--   guard 123: RESULT OK — PO-123-7/11 + PO-118-1/2 + INV-4 + PO-115-1/2/3/4/6/8 + PO-SEC-1/4/5 (… 16 pré-existentes …)
--   guard 119: RESULT OK — PO-119-4 + PO-SEC-119-1/3 + PO-119-5 (RPC 29 ms; 16 pré-existentes excluídos; desfeito)
-- RESULTADO REGISTRADO — PROD (kwqjtdsqkkbebfiaxubb), 2026-11-28, aprovação do PO no #985 (fixture NÃO roda em prod):
--   SC-001 (RPC com p_excluded_user_ids '{}'): total_users 128 → 96 e signups 128 → 96 (−32 = fila viva, todas confirmadas)
--   md5(prosrc) 6279403d… = arquivo · prosecdef true · proconfig {search_path=""} · anon/authenticated sem EXECUTE
--
-- Fixture (só ela conta: todo usuário pré-existente vai em p_excluded_user_ids). Confirmadas, salvo nota:
--   A  pending                       → oculta (tem tratamento: não pode contar em protocols)
--   D  deferred                      → oculta
--   AP approved, não executada       → oculta
--   E  approved, executed_at         → visível (não é linha viva)
--   V  void                          → visível
--   N  sem fila                      → visível (tem tratamento)
--   V2 void antiga + pending nova    → oculta (basta UMA linha viva)
--   I  interna (env) + pending       → oculta 1×; excluded_count conta só a env
--   U  pending, NÃO confirmada       → fora de signups/signups_unconfirmed
--   W  sem fila, NÃO confirmada      → em signups_unconfirmed
--   C  pending → void entre chamadas → oculta, depois visível (PO-131-2)

DO $$
DECLARE
  a uuid := gen_random_uuid(); d uuid := gen_random_uuid(); ap uuid := gen_random_uuid();
  e uuid := gen_random_uuid(); v uuid := gen_random_uuid(); n uuid := gen_random_uuid();
  v2 uuid := gen_random_uuid(); i uuid := gen_random_uuid(); u uuid := gen_random_uuid();
  w uuid := gen_random_uuid(); c uuid := gen_random_uuid(); adm uuid := gen_random_uuid();
  hidden uuid[]; others uuid[]; excl uuid[]; m uuid; r jsonb; mode_since timestamptz; k int;
BEGIN
  SELECT coalesce(array_agg(id), '{}') INTO others FROM auth.users;
  excl := others || i;
  hidden := ARRAY[a, d, ap, v2, i, u, c];

  INSERT INTO auth.users (id, email, created_at, last_sign_in_at, email_confirmed_at) VALUES
    (a,  'growth-131-a@fixture.test',  now(), now(), now()),
    (d,  'growth-131-d@fixture.test',  now(), now(), now()),
    (ap, 'growth-131-ap@fixture.test', now(), now(), now()),
    (e,  'growth-131-e@fixture.test',  now(), now(), now()),
    (v,  'growth-131-v@fixture.test',  now(), now(), now()),
    (n,  'growth-131-n@fixture.test',  now(), now(), now()),
    (v2, 'growth-131-v2@fixture.test', now(), now(), now()),
    (i,  'growth-131-i@fixture.test',  now(), now(), now()),
    (u,  'growth-131-u@fixture.test',  now(), now(), NULL),
    (w,  'growth-131-w@fixture.test',  now(), now(), NULL),
    (c,  'growth-131-c@fixture.test',  now(), now(), now());

  INSERT INTO public.medicines (user_id, name) VALUES (a, 'Med A') RETURNING id INTO m;
  INSERT INTO public.protocols (user_id, medicine_id, name, frequency, start_date) VALUES (a, m, 'Trat A', 'diário', current_date);
  INSERT INTO public.medicines (user_id, name) VALUES (n, 'Med N') RETURNING id INTO m;
  INSERT INTO public.protocols (user_id, medicine_id, name, frequency, start_date) VALUES (n, m, 'Trat N', 'diário', current_date);

  INSERT INTO public.prune_queue (user_id, reason, scheduled_at, eligible_at, decision, decided_at, decided_by, note, reevaluate_at, executed_at, void_reason) VALUES
    (a,  'legacy_no_consent',     now(), now() + interval '60 days', 'pending',  NULL,  NULL, NULL, NULL, NULL, NULL),
    (d,  'legacy_no_consent',     now(), now() + interval '60 days', 'deferred', now(), adm,  'reavaliar', now() + interval '30 days', NULL, NULL),
    (ap, 'legacy_no_consent',     now(), now() + interval '60 days', 'approved', now(), adm,  NULL, NULL, NULL, NULL),
    (e,  'legacy_no_consent',     now(), now() + interval '60 days', 'approved', now(), adm,  NULL, NULL, now(), NULL),
    (v,  'legacy_no_consent',     now(), now() + interval '60 days', 'void',     NULL,  NULL, NULL, NULL, NULL, 'consentiu'),
    (v2, 'legacy_no_consent',     now() - interval '90 days', now() - interval '30 days', 'void', NULL, NULL, NULL, NULL, NULL, 'consentiu'),
    (v2, 'onboarding_no_consent', now(), now() + interval '60 days', 'pending',  NULL,  NULL, NULL, NULL, NULL, NULL),
    (i,  'legacy_no_consent',     now(), now() + interval '60 days', 'pending',  NULL,  NULL, NULL, NULL, NULL, NULL),
    (u,  'unconfirmed_signup',    now(), now() + interval '60 days', 'pending',  NULL,  NULL, NULL, NULL, NULL, NULL),
    (c,  'legacy_no_consent',     now(), now() + interval '60 days', 'pending',  NULL,  NULL, NULL, NULL, NULL, NULL);

  -- ===== PO-131-1: dois modos (Base total e recorte), como service_role =====
  FOREACH mode_since IN ARRAY ARRAY[NULL, now() - interval '1 minute']::timestamptz[] LOOP
    SET LOCAL ROLE service_role;
    r := public.get_admin_growth_analytics(100, 0, excl, mode_since);
    RESET ROLE;

    -- visíveis confirmadas: E, V, N
    IF (r->>'total_users')::int <> 3 OR (r#>>'{totals,users}')::int <> 3 OR (r#>>'{totals,new_7d}')::int <> 3 THEN
      RAISE EXCEPTION 'PO-131-1 [since=%]: total_users=% totals.users=%', mode_since, r->'total_users', r#>'{totals,users}';
    END IF;
    -- funil: E, V, N, W (U oculta mesmo não confirmada)
    IF (r#>>'{totals,signups}')::int <> 4 OR (r#>>'{totals,signups_unconfirmed}')::int <> 1
       OR (r#>>'{totals,confirmation_pct}')::numeric <> 75.0 THEN
      RAISE EXCEPTION 'PO-131-1 [since=%]: funil=% / %', mode_since, r#>'{totals,signups}', r#>'{totals,signups_unconfirmed}';
    END IF;
    -- tratamento da oculta A fora de todo agregado
    IF (r#>>'{totals,protocols}')::int <> 1 OR (r#>>'{totals,users_with_protocols}')::int <> 1
       OR (r#>>'{denominators,protocols_all}')::int <> 1 THEN
      RAISE EXCEPTION 'PO-131-1 [since=%]: protocols=%', mode_since, r#>'{totals,protocols}';
    END IF;
    -- excluded_count = só a env (pré-existentes + I), sem somar a fila
    IF (r->>'excluded_count')::int <> cardinality(excl) THEN
      RAISE EXCEPTION 'PO-131-1/E-3: excluded_count=% esperado %', r->'excluded_count', cardinality(excl);
    END IF;
    -- lista: exatamente E, V, N; nenhuma oculta
    SELECT count(*) INTO k FROM jsonb_array_elements(r->'users') x WHERE (x->>'user_id')::uuid = ANY (hidden);
    IF k > 0 OR jsonb_array_length(r->'users') <> 3
       OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'users') x WHERE (x->>'user_id')::uuid = e) THEN
      RAISE EXCEPTION 'PO-131-1 [since=%]: lista tem % ocultas, % itens', mode_since, k, jsonb_array_length(r->'users');
    END IF;
  END LOOP;

  -- ===== PO-131-2: void devolve C ao painel na carga seguinte =====
  UPDATE public.prune_queue SET decision = 'void', void_reason = 'consentiu' WHERE user_id = c AND decision = 'pending';
  SET LOCAL ROLE service_role;
  r := public.get_admin_growth_analytics(100, 0, excl);
  RESET ROLE;
  IF (r->>'total_users')::int <> 4 OR (r#>>'{totals,signups}')::int <> 5
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'users') x WHERE (x->>'user_id')::uuid = c) THEN
    RAISE EXCEPTION 'PO-131-2: após void total=% signups=%', r->'total_users', r#>'{totals,signups}';
  END IF;

  -- grants e definer (ADR-119 / INV-2)
  IF has_function_privilege('anon', 'public.get_admin_growth_analytics(integer, integer, uuid[], timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.get_admin_growth_analytics(integer, integer, uuid[], timestamptz)', 'EXECUTE')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'get_admin_growth_analytics' AND prosecdef AND provolatile = 's'
                    AND proconfig = ARRAY['search_path=""'] AND prosrc LIKE '%public.prune_queue%') THEN
    RAISE EXCEPTION 'INV-2: grants/definer/stable';
  END IF;

  RAISE EXCEPTION 'RESULT OK — PO-131-1 (2 modos, service_role) + PO-131-2 (void) + INV-2 (% pré-existentes excluídos; desfeito)',
    coalesce(array_length(others, 1), 0);
END $$;
