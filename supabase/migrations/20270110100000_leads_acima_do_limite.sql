-- Limite de leads e contatos: cadastro manual para no limite; o que chega pelo WhatsApp tem uma tolerância (padrão 10%) e,
-- passando dela, o contato novo fica RETIDO (não se perde) até a conta ampliar o plano. Idempotente.

-- Tolerância para o que chega sozinho (WhatsApp, importação): padrão 10%, ajustável por plano em features.overage_pct (0 a 50)
CREATE OR REPLACE FUNCTION public.f5_saas_overage_pct(p_master uuid) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT LEAST(50, GREATEST(0, COALESCE((SELECT NULLIF(p.features ->> 'overage_pct', '')::int
                                         FROM public.saas_accounts a JOIN public.saas_plans p ON p.id = a.plan_id WHERE a.master_id = p_master), 10)))
$$;
REVOKE ALL ON FUNCTION public.f5_saas_overage_pct(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_saas_count_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lim int; used int; cap int;
BEGIN
  IF NEW.master_id IS NULL THEN RETURN NEW; END IF;
  lim := NULLIF(public.f5_entitlements(NEW.master_id) -> 'limits' ->> TG_ARGV[0], '')::int;
  IF lim IS NULL THEN RETURN NEW; END IF;
  used := public.f5_saas_usage_key(NEW.master_id, TG_ARGV[0]);
  -- pessoa logada (cadastro manual): trava no limite. Servidor (WhatsApp, importação): trava só depois da tolerância.
  cap := CASE WHEN auth.uid() IS NOT NULL THEN lim ELSE lim + ceil(lim * public.f5_saas_overage_pct(NEW.master_id) / 100.0)::int END;
  IF used >= cap THEN
    RAISE EXCEPTION 'LIMITE_DO_PLANO: O plano desta conta atingiu o limite de % (máximo: %). Faça o upgrade para continuar.',
      CASE TG_ARGV[0] WHEN 'leads' THEN 'leads' ELSE 'contatos' END, lim USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_saas_count_guard() FROM PUBLIC, anon, authenticated;

-- Contatos retidos: chegaram pelo WhatsApp acima da tolerância. A mensagem original fica guardada na caixa de entrada (whatsapp_inbox)
CREATE TABLE IF NOT EXISTS public.held_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  venue_id uuid,
  inbox_id uuid UNIQUE,
  phone text,
  name text,
  preview text,
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'released', 'discarded')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS held_leads_master_idx ON public.held_leads (master_id, status, created_at DESC);
ALTER TABLE public.held_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.held_leads FROM anon, authenticated;

-- Só o servidor (webhook) chama: guarda o contato e tira a mensagem da fila de reprocessamento automático
CREATE OR REPLACE FUNCTION public.wa_hold_lead(p_master uuid, p_venue uuid, p_inbox uuid, p_phone text, p_name text, p_preview text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_master IS NULL THEN RETURN; END IF;
  INSERT INTO public.held_leads (master_id, venue_id, inbox_id, phone, name, preview)
  VALUES (p_master, p_venue, p_inbox, left(p_phone, 40), left(p_name, 120), left(p_preview, 300))
  ON CONFLICT (inbox_id) DO NOTHING;
  IF p_inbox IS NOT NULL THEN
    UPDATE public.whatsapp_inbox SET status = 'held', attempts = 5, error = 'LIMITE_DO_PLANO', master_id = COALESCE(master_id, p_master) WHERE id = p_inbox;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.wa_hold_lead(uuid, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;

-- Retidos vistos pela conta: total, contatos distintos e os mais recentes
CREATE OR REPLACE FUNCTION public.my_held_leads() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL THEN RETURN jsonb_build_object('count', 0, 'items', '[]'::jsonb, 'overage_pct', 10); END IF;
  RETURN jsonb_build_object(
    'count', (SELECT count(DISTINCT COALESCE(phone, id::text)) FROM public.held_leads WHERE master_id = m AND status = 'held'),
    'overage_pct', public.f5_saas_overage_pct(m),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'phone', h.phone, 'preview', h.preview, 'created_at', h.created_at) ORDER BY h.created_at DESC)
                       FROM (SELECT * FROM public.held_leads WHERE master_id = m AND status = 'held' ORDER BY created_at DESC LIMIT 30) h), '[]'::jsonb));
END $$;

-- Depois do upgrade: devolve as mensagens retidas à fila (o reprocessamento automático cria os leads)
CREATE OR REPLACE FUNCTION public.held_leads_release() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id(); lim int; used int; n int;
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN RAISE EXCEPTION 'Só o responsável principal libera os contatos retidos.' USING ERRCODE = '42501'; END IF;
  lim := NULLIF(public.f5_entitlements(m) -> 'limits' ->> 'leads', '')::int;
  used := public.f5_saas_usage_key(m, 'leads');
  IF lim IS NOT NULL AND used >= lim THEN RAISE EXCEPTION 'Seu plano ainda está no limite de leads. Faça o upgrade e libere de novo.'; END IF;
  UPDATE public.whatsapp_inbox SET status = 'received', attempts = 0, error = NULL
   WHERE id IN (SELECT inbox_id FROM public.held_leads WHERE master_id = m AND status = 'held' AND inbox_id IS NOT NULL);
  UPDATE public.held_leads SET status = 'released' WHERE master_id = m AND status = 'held';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.held_leads_discard() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id(); n int;
BEGIN
  IF m IS NULL OR public.f5_current_collaborator_id() IS DISTINCT FROM m THEN RAISE EXCEPTION 'Só o responsável principal descarta os contatos retidos.' USING ERRCODE = '42501'; END IF;
  UPDATE public.whatsapp_inbox SET status = 'done', error = NULL, processed_at = now()
   WHERE id IN (SELECT inbox_id FROM public.held_leads WHERE master_id = m AND status = 'held' AND inbox_id IS NOT NULL);
  UPDATE public.held_leads SET status = 'discarded' WHERE master_id = m AND status = 'held';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.my_held_leads(), public.held_leads_release(), public.held_leads_discard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_held_leads(), public.held_leads_release(), public.held_leads_discard() TO authenticated;

-- A exclusão da conta apaga os retidos (têm telefone e nome de terceiros); a tabela segue o filtro padrão por master_id
