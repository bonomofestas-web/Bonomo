-- Teste de cliente com prazo, tela de Uso do Master e bloqueio de escrita no BANCO.
-- Segurança: o prazo e o plano só mudam por funções da plataforma (admin da plataforma); o navegador nunca grava essas tabelas.
-- Teste vencido ou assinatura bloqueada: a pessoa ainda entra e vê tudo, mas o banco recusa qualquer gravação feita por ela
-- (nem o console do navegador contorna). Dados que chegam pelo servidor (WhatsApp) continuam sendo guardados. Idempotente.

ALTER TABLE public.saas_accounts ADD COLUMN IF NOT EXISTS test_until date;

CREATE OR REPLACE FUNCTION public.f5_test_state(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN a.test_until IS NULL THEN NULL ELSE jsonb_build_object(
    'until', a.test_until,
    'days_left', GREATEST(0, a.test_until - public.f5_saas_today() + 1),
    'expired', public.f5_saas_today() > a.test_until) END
  FROM public.saas_accounts a WHERE a.master_id = p_master
$$;

-- Conta somente leitura? (teste vencido ou assinatura bloqueada). Usada pelo bloqueio de escrita e pelo servidor.
CREATE OR REPLACE FUNCTION public.f5_account_locked(p_master uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_master IS NULL THEN RETURN NULL; END IF;
  IF COALESCE((public.f5_test_state(p_master) ->> 'expired')::boolean, false) THEN
    RETURN 'Seu período de teste terminou. Você continua vendo todos os seus dados, mas não consegue registrar nada novo. Fale com o F5 System para ativar o plano.';
  END IF;
  IF public.f5_billing_state(p_master) ->> 'state' = 'blocked' THEN
    RETURN 'O acesso desta conta está em modo somente leitura. Fale com o F5 System para regularizar.';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.f5_test_state(uuid), public.f5_account_locked(uuid) FROM PUBLIC, anon, authenticated;

-- Bloqueio de escrita: só vale para quem está logado no navegador (auth.uid()); o servidor (service role) e a plataforma passam.
CREATE OR REPLACE FUNCTION public.f5_locked_write_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; v_msg text; v_row jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  v_row := to_jsonb(COALESCE(NEW, OLD));
  v_master := NULLIF(v_row ->> 'master_id', '')::uuid;
  IF v_master IS NOT NULL THEN
    v_msg := public.f5_account_locked(v_master);
    IF v_msg IS NOT NULL AND NOT public.f5_is_dev() AND NOT public.f5_is_platform_admin() THEN
      RAISE EXCEPTION 'TESTE_ENCERRADO: %', v_msg USING errcode = 'P0001';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.f5_locked_write_guard() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads', 'lead_activities', 'contacts', 'contact_dependents', 'contracts', 'contract_funnel_placements', 'clients',
                           'commercial_funnels', 'venues', 'quick_messages', 'user_pinned_leads', 'lead_participants', 'sources', 'debutantes'] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = 'master_id') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_f5_locked_write ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_f5_locked_write BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.f5_locked_write_guard()', t);
    END IF;
  END LOOP;
END $$;

-- Gestão: define, estende ou encerra o teste (só admin da plataforma). Sem data = conta deixa de estar em teste.
CREATE OR REPLACE FUNCTION public.platform_set_test(p_master uuid, p_until date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_accounts SET test_until = p_until,
    status = CASE WHEN p_until IS NOT NULL AND status = 'active' THEN 'trial' WHEN p_until IS NULL AND status = 'trial' THEN 'active' ELSE status END,
    updated_at = now()
  WHERE master_id = p_master;
  IF NOT FOUND THEN RAISE EXCEPTION 'Salve o cadastro do cliente primeiro.'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.platform_set_test(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_set_test(uuid, date) TO authenticated;

-- Estado do teste de uma conta, para a Gestão
CREATE OR REPLACE FUNCTION public.platform_test_state(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN public.f5_test_state(p_master);
END $$;
REVOKE ALL ON FUNCTION public.platform_test_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_test_state(uuid) TO authenticated;

-- Uso da conta (só o dono): limites do plano, o que já foi usado e o teste. A conta vem da sessão, nunca de parâmetro.
CREATE OR REPLACE FUNCTION public.my_account_status() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me public.collaborators%ROWTYPE;
  v_master uuid;
  v_month_start timestamptz := (date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')) AT TIME ZONE 'America/Sao_Paulo';
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE id = auth.uid() AND COALESCE(active, true);
  IF NOT FOUND THEN RAISE EXCEPTION 'Sem permissão.' USING errcode = '42501'; END IF;
  v_master := COALESCE(v_me.master_id, v_me.id);
  RETURN jsonb_build_object(
    'test', public.f5_test_state(v_master),
    'locked', public.f5_account_locked(v_master),
    -- a tela de Uso é do dono da conta: colaborador recebe só o estado do teste (para o aviso no topo)
    'usage', CASE WHEN lower(v_me.role) = 'master' AND v_master = v_me.id THEN public.f5_saas_usage(v_master) || jsonb_build_object(
      'leads', (SELECT count(*) FROM public.leads WHERE master_id = v_master),
      'contacts', (SELECT count(*) FROM public.contacts WHERE master_id = v_master),
      'contracts', (SELECT count(*) FROM public.contracts WHERE master_id = v_master),
      'messages_month', (SELECT count(*) FROM public.lead_activities WHERE master_id = v_master AND type = 'contact' AND "timestamp" >= v_month_start),
      'calls_month', (SELECT count(*) FROM public.lead_calls WHERE master_id = v_master AND started_at >= v_month_start),
      'call_minutes_month', (SELECT COALESCE(round(sum(duration_seconds) / 60.0), 0) FROM public.lead_calls WHERE master_id = v_master AND started_at >= v_month_start)
    ) ELSE NULL END,
    'limits', CASE WHEN lower(v_me.role) = 'master' AND v_master = v_me.id THEN public.f5_entitlements(v_master) -> 'limits' ELSE NULL END
  );
END $$;
REVOKE ALL ON FUNCTION public.my_account_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_account_status() TO authenticated;
