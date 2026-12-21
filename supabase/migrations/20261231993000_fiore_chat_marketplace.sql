-- Chat do Fiore na tela e pedidos do Marketplace. Idempotente; tudo com master_id e sem acesso direto do navegador.

-- 1) Mensagens do chat web do Fiore (o servidor escreve e lê; o navegador só chama a API autenticada)
CREATE TABLE IF NOT EXISTS public.fiore_web_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.fiore_contacts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fiore_web_messages_contact ON public.fiore_web_messages (contact_id, created_at DESC);
ALTER TABLE public.fiore_web_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_web_messages FROM anon, authenticated;

-- Por onde o Fiore deve responder neste telefone: WhatsApp (padrão) ou o chat da tela (por pouco tempo, depois de uma mensagem digitada lá)
ALTER TABLE public.fiore_sessions ADD COLUMN IF NOT EXISTS reply_channel TEXT NOT NULL DEFAULT 'whatsapp';
ALTER TABLE public.fiore_sessions ADD COLUMN IF NOT EXISTS web_at TIMESTAMPTZ;

-- 2) Pedidos do Marketplace (loja de avatares): o Master pede, a Gestão atende
CREATE TABLE IF NOT EXISTS public.marketplace_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  requested_by UUID,
  requested_by_name TEXT,
  item_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'contacted', 'done', 'canceled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  handled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_master ON public.marketplace_orders (master_id, created_at DESC);
ALTER TABLE public.marketplace_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_orders FROM anon, authenticated;
GRANT SELECT ON public.marketplace_orders TO authenticated;
DROP POLICY IF EXISTS marketplace_orders_read_master ON public.marketplace_orders;
CREATE POLICY marketplace_orders_read_master ON public.marketplace_orders FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());

-- Só o dono da conta (Master) pede; o servidor de banco define a conta e a pessoa
CREATE OR REPLACE FUNCTION public.marketplace_request(p_item_id TEXT, p_item_name TEXT, p_note TEXT DEFAULT NULL) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me public.collaborators%ROWTYPE; v_id UUID;
BEGIN
  SELECT * INTO v_me FROM public.collaborators WHERE id = auth.uid() AND active IS DISTINCT FROM false;
  IF NOT FOUND OR v_me.role <> 'master' OR COALESCE(v_me.master_id, v_me.id) <> v_me.id THEN
    RAISE EXCEPTION 'Somente o dono da conta pede no Marketplace.' USING errcode = '42501';
  END IF;
  IF length(coalesce(p_item_id, '')) = 0 OR length(coalesce(p_item_name, '')) = 0 THEN RAISE EXCEPTION 'Item inválido.'; END IF;
  INSERT INTO public.marketplace_orders (master_id, requested_by, requested_by_name, item_id, item_name, note)
  VALUES (v_me.id, v_me.id, v_me.name, left(p_item_id, 60), left(p_item_name, 120), left(p_note, 500)) RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.marketplace_request(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketplace_request(TEXT, TEXT, TEXT) TO authenticated;

-- Central de Gestão: todos os pedidos e a mudança de situação (só admin da plataforma)
CREATE OR REPLACE FUNCTION public.platform_marketplace_orders() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC) FROM (
      SELECT o.id, o.master_id, o.item_id, o.item_name, o.note, o.status, o.created_at, o.handled_at, o.requested_by_name,
             COALESCE(a.company_name, c.name) AS account_name, c.email
      FROM public.marketplace_orders o
      LEFT JOIN public.collaborators c ON c.id = o.master_id
      LEFT JOIN public.saas_accounts a ON a.master_id = o.master_id
      ORDER BY o.created_at DESC LIMIT 200
    ) r), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.platform_marketplace_orders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_marketplace_orders() TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_marketplace_set_status(p_id UUID, p_status TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF p_status NOT IN ('pending', 'contacted', 'done', 'canceled') THEN RAISE EXCEPTION 'Situação inválida.'; END IF;
  UPDATE public.marketplace_orders SET status = p_status, handled_at = CASE WHEN p_status = 'pending' THEN NULL ELSE now() END WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.platform_marketplace_set_status(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_marketplace_set_status(UUID, TEXT) TO authenticated;
