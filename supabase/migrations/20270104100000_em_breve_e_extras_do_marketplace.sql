-- 1) "Em breve": lista editável pela Gestão (catálogo da plataforma, igual ao Marketplace: todos leem os ativos, só o admin da plataforma escreve).
CREATE TABLE IF NOT EXISTS public.coming_soon_items (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'sparkles',
  status TEXT NOT NULL DEFAULT 'em_breve' CHECK (status IN ('em_breve', 'em_teste')),
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.coming_soon_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coming_soon_items FROM anon, authenticated;
GRANT SELECT ON public.coming_soon_items TO authenticated;
DROP POLICY IF EXISTS coming_soon_read_active ON public.coming_soon_items;
CREATE POLICY coming_soon_read_active ON public.coming_soon_items FOR SELECT TO authenticated USING (active);

CREATE OR REPLACE FUNCTION public.platform_coming_soon_items() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.sort_order, i.created_at) FROM public.coming_soon_items i), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_coming_soon_save(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id TEXT := NULLIF(btrim(p->>'id'), '');
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_id IS NULL OR length(btrim(coalesce(p->>'title', ''))) = 0 THEN RAISE EXCEPTION 'Informe o código e o título.'; END IF;
  IF coalesce(p->>'status', 'em_breve') NOT IN ('em_breve', 'em_teste') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
  INSERT INTO public.coming_soon_items (id, title, description, icon, status, active, sort_order)
  VALUES (v_id, left(p->>'title', 120), left(coalesce(p->>'description', ''), 600), left(coalesce(NULLIF(btrim(p->>'icon'), ''), 'sparkles'), 40),
          coalesce(p->>'status', 'em_breve'), coalesce((p->>'active')::boolean, true), coalesce((p->>'sort_order')::int, 100))
  ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, icon = EXCLUDED.icon,
    status = EXCLUDED.status, active = EXCLUDED.active, sort_order = EXCLUDED.sort_order, updated_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.platform_coming_soon_delete(p_id TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  DELETE FROM public.coming_soon_items WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.platform_coming_soon_items(), public.platform_coming_soon_save(jsonb), public.platform_coming_soon_delete(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_coming_soon_items(), public.platform_coming_soon_save(jsonb), public.platform_coming_soon_delete(text) TO authenticated;

INSERT INTO public.coming_soon_items (id, title, description, icon, sort_order) VALUES
('instagram-direct', 'Instagram Direct', 'Conecte o Instagram e responda o direct dentro do mesmo atendimento do WhatsApp.', 'instagram', 10),
('tiktok-direct', 'TikTok Direct', 'Receba e responda as mensagens do TikTok direto no F5.', 'music', 20),
('google-ads', 'Google Ads', 'Conexão com o Google Ads para ver o que cada campanha traz de contato e venda.', 'search', 30),
('meta-ads-mcp', 'Meta Ads via MCP', 'Conecte o Meta Ads por MCP para o seu avatar ou gestor acompanhar e ajustar campanhas.', 'megaphone', 40),
('sms', 'Envio de SMS', 'Dispare SMS para leads e clientes, com histórico na ficha.', 'message-square', 50),
('email', 'Envio de e-mail', 'Envie e-mails pelo sistema e guarde a conversa na ficha do contato.', 'mail', 60),
('fluxos', 'Fluxos personalizados', 'Monte os seus próprios fluxos de automação, com gatilhos, condições e ações.', 'workflow', 70)
ON CONFLICT (id) DO NOTHING;

-- 2) Extras do Marketplace: itens que somam ao limite do plano (mais um número, mais um colaborador...)
ALTER TABLE public.marketplace_items
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'avatar',
  ADD COLUMN IF NOT EXISTS addon_limit TEXT,
  ADD COLUMN IF NOT EXISTS addon_qty INTEGER NOT NULL DEFAULT 1;
DO $$ BEGIN
  ALTER TABLE public.marketplace_items ADD CONSTRAINT marketplace_items_kind_check CHECK (kind IN ('avatar', 'addon'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.marketplace_items ADD CONSTRAINT marketplace_items_addon_qty_check CHECK (addon_qty >= 1 AND addon_qty <= 1000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE OR REPLACE FUNCTION public.platform_marketplace_item_save(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id TEXT := NULLIF(btrim(p->>'id'), '');
  v_kind TEXT := coalesce(NULLIF(p->>'kind', ''), 'avatar');
  v_limit TEXT := NULLIF(btrim(p->>'addon_limit'), '');
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_id IS NULL OR length(btrim(coalesce(p->>'name', ''))) = 0 THEN RAISE EXCEPTION 'Informe o código e o nome.'; END IF;
  IF v_kind NOT IN ('avatar', 'addon') THEN RAISE EXCEPTION 'Tipo inválido.'; END IF;
  IF v_kind = 'addon' AND v_limit IS NULL THEN RAISE EXCEPTION 'Escolha qual limite o extra aumenta.'; END IF;
  INSERT INTO public.marketplace_items (id, name, role_title, tagline, description, photo_url, price_cents, period_label, schedule_text, limits_text, what_it_does, impacts, active, sort_order, kind, addon_limit, addon_qty)
  VALUES (v_id, left(p->>'name', 120), left(coalesce(p->>'role_title', ''), 160), left(coalesce(p->>'tagline', ''), 240), left(coalesce(p->>'description', ''), 4000),
          NULLIF(btrim(p->>'photo_url'), ''), GREATEST(0, coalesce((p->>'price_cents')::int, 0)), left(coalesce(p->>'period_label', 'por mês'), 60),
          left(coalesce(p->>'schedule_text', ''), 200), left(coalesce(p->>'limits_text', ''), 200),
          CASE WHEN jsonb_typeof(p->'what_it_does') = 'array' THEN p->'what_it_does' ELSE '[]'::jsonb END,
          CASE WHEN jsonb_typeof(p->'impacts') = 'array' THEN p->'impacts' ELSE '[]'::jsonb END,
          coalesce((p->>'active')::boolean, true), coalesce((p->>'sort_order')::int, 100),
          v_kind, CASE WHEN v_kind = 'addon' THEN v_limit END, GREATEST(1, coalesce((p->>'addon_qty')::int, 1)))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role_title = EXCLUDED.role_title, tagline = EXCLUDED.tagline, description = EXCLUDED.description,
    photo_url = EXCLUDED.photo_url, price_cents = EXCLUDED.price_cents, period_label = EXCLUDED.period_label, schedule_text = EXCLUDED.schedule_text,
    limits_text = EXCLUDED.limits_text, what_it_does = EXCLUDED.what_it_does, impacts = EXCLUDED.impacts, active = EXCLUDED.active,
    sort_order = EXCLUDED.sort_order, kind = EXCLUDED.kind, addon_limit = EXCLUDED.addon_limit, addon_qty = EXCLUDED.addon_qty, updated_at = now();
END $$;

-- Extras comprados: nascem quando a Gestão marca o pedido como concluído e saem se ele deixar de estar concluído.
CREATE TABLE IF NOT EXISTS public.account_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  order_id UUID NOT NULL UNIQUE REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  limit_id TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'canceled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_account_addons_master ON public.account_addons (master_id) WHERE status = 'active';
ALTER TABLE public.account_addons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_addons FROM anon, authenticated;
GRANT SELECT ON public.account_addons TO authenticated;
DROP POLICY IF EXISTS account_addons_read_master ON public.account_addons;
CREATE POLICY account_addons_read_master ON public.account_addons FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());

CREATE OR REPLACE FUNCTION public.f5_marketplace_addon_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE it public.marketplace_items%ROWTYPE;
BEGIN
  SELECT * INTO it FROM public.marketplace_items WHERE id = NEW.item_id;
  IF NOT FOUND OR it.kind <> 'addon' OR it.addon_limit IS NULL THEN RETURN NEW; END IF;
  IF NEW.status = 'done' THEN
    INSERT INTO public.account_addons (master_id, order_id, item_id, limit_id, qty)
    VALUES (NEW.master_id, NEW.id, NEW.item_id, it.addon_limit, it.addon_qty)
    ON CONFLICT (order_id) DO UPDATE SET status = 'active';
  ELSE
    UPDATE public.account_addons SET status = 'canceled' WHERE order_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS marketplace_addon_sync ON public.marketplace_orders;
CREATE TRIGGER marketplace_addon_sync AFTER UPDATE OF status ON public.marketplace_orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.f5_marketplace_addon_sync();

-- O limite efetivo = plano + extras ativos (limite ilimitado continua ilimitado)
DO $$ BEGIN
  IF to_regprocedure('public.f5_entitlements_base(uuid)') IS NULL THEN
    ALTER FUNCTION public.f5_entitlements(uuid) RENAME TO f5_entitlements_base;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r jsonb := public.f5_entitlements_base(p_master);
  lim jsonb := COALESCE(r -> 'limits', '{}'::jsonb);
  x record;
BEGIN
  FOR x IN SELECT limit_id, sum(qty)::int AS qty FROM public.account_addons WHERE master_id = p_master AND status = 'active' GROUP BY limit_id LOOP
    IF (lim ->> x.limit_id) IS NOT NULL THEN
      lim := lim || jsonb_build_object(x.limit_id, (lim ->> x.limit_id)::int + x.qty);
    END IF;
  END LOOP;
  RETURN r || jsonb_build_object('limits', lim);
END $$;

-- 3) Números para ligação: de todos os números de WhatsApp da conta, só alguns ligam
ALTER TABLE public.sources ADD COLUMN IF NOT EXISTS calls_enabled BOOLEAN NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.f5_sources_call_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lim int; used int;
BEGIN
  IF NEW.type IS DISTINCT FROM 'whatsapp_api' OR NOT COALESCE(NEW.calls_enabled, true) OR NEW.master_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND COALESCE(OLD.calls_enabled, true) THEN RETURN NEW; END IF;
  lim := NULLIF(public.f5_entitlements(NEW.master_id) -> 'limits' ->> 'call_numbers', '')::int;
  IF lim IS NULL THEN RETURN NEW; END IF;
  SELECT count(*) INTO used FROM public.sources WHERE master_id = NEW.master_id AND type = 'whatsapp_api' AND calls_enabled AND id IS DISTINCT FROM NEW.id;
  IF used >= lim THEN
    -- número novo entra sem ligação; ligar um existente é recusado com o motivo
    IF TG_OP = 'INSERT' THEN NEW.calls_enabled := false; RETURN NEW; END IF;
    RAISE EXCEPTION 'O plano desta conta atingiu o limite de números para ligação (%). Compre mais no Marketplace ou fale com o F5 System.', lim USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_sources_call_guard ON public.sources;
CREATE TRIGGER zz_sources_call_guard BEFORE INSERT OR UPDATE OF calls_enabled ON public.sources FOR EACH ROW EXECUTE FUNCTION public.f5_sources_call_guard();

CREATE OR REPLACE FUNCTION public.f5_saas_usage(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_saas_usage_base(p_master)
      || jsonb_build_object('custom_avatars', (SELECT count(*) FROM public.account_avatars WHERE master_id = p_master AND is_custom),
                            'call_numbers', (SELECT count(*) FROM public.sources WHERE master_id = p_master AND type = 'whatsapp_api' AND calls_enabled))
$$;

-- Extras de partida (preços para a Gestão ajustar; não sobrescreve o que já foi editado)
INSERT INTO public.marketplace_items (id, name, role_title, tagline, description, price_cents, period_label, what_it_does, impacts, sort_order, kind, addon_limit, addon_qty) VALUES
('extra-whatsapp', 'Número de WhatsApp extra', 'Mais um número conectado', 'Some um número ao que o seu plano já inclui.', 'Conecte mais um número de WhatsApp à conta, com funil e equipe próprios.', 9700, 'por mês', '[]'::jsonb, '[]'::jsonb, 200, 'addon', 'whatsapp', 1),
('extra-ligacao', 'Número para ligação', 'Mais um número que liga', 'Entre os seus números, escolha mais um para ligar e gravar chamadas.', 'Libera mais um número de WhatsApp para fazer e receber ligações pelo F5, com gravação.', 6700, 'por mês', '[]'::jsonb, '[]'::jsonb, 210, 'addon', 'call_numbers', 1),
('extra-usuario', 'Colaborador extra', 'Mais um acesso ao sistema', 'Adicione mais um membro à equipe, com a sessão dele.', 'Soma mais um usuário ao limite do seu plano, com login e permissões próprios.', 4900, 'por mês', '[]'::jsonb, '[]'::jsonb, 220, 'addon', 'users', 1)
ON CONFLICT (id) DO NOTHING;
