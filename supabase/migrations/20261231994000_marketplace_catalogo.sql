-- Catálogo do Marketplace (avatares de IA à venda). É da plataforma, não de um Master: todos os Masters veem os itens ativos;
-- só o admin da plataforma cria, edita e apaga (pela Central de Gestão). Idempotente.
CREATE TABLE IF NOT EXISTS public.marketplace_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role_title TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  photo_url TEXT,
  price_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  period_label TEXT NOT NULL DEFAULT 'por mês',
  schedule_text TEXT NOT NULL DEFAULT '',
  limits_text TEXT NOT NULL DEFAULT '',
  what_it_does JSONB NOT NULL DEFAULT '[]'::jsonb,
  impacts JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.marketplace_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_items FROM anon, authenticated;
GRANT SELECT ON public.marketplace_items TO authenticated;
DROP POLICY IF EXISTS marketplace_items_read_active ON public.marketplace_items;
CREATE POLICY marketplace_items_read_active ON public.marketplace_items FOR SELECT TO authenticated USING (active);

CREATE OR REPLACE FUNCTION public.platform_marketplace_items() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.sort_order, i.created_at) FROM public.marketplace_items i), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.platform_marketplace_items() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_marketplace_items() TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_marketplace_item_save(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id TEXT := NULLIF(btrim(p->>'id'), '');
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_id IS NULL OR length(btrim(coalesce(p->>'name', ''))) = 0 THEN RAISE EXCEPTION 'Informe o código e o nome.'; END IF;
  INSERT INTO public.marketplace_items (id, name, role_title, tagline, description, photo_url, price_cents, period_label, schedule_text, limits_text, what_it_does, impacts, active, sort_order)
  VALUES (v_id, left(p->>'name', 120), left(coalesce(p->>'role_title', ''), 160), left(coalesce(p->>'tagline', ''), 240), left(coalesce(p->>'description', ''), 4000),
          NULLIF(btrim(p->>'photo_url'), ''), GREATEST(0, coalesce((p->>'price_cents')::int, 0)), left(coalesce(p->>'period_label', 'por mês'), 60),
          left(coalesce(p->>'schedule_text', ''), 200), left(coalesce(p->>'limits_text', ''), 200),
          CASE WHEN jsonb_typeof(p->'what_it_does') = 'array' THEN p->'what_it_does' ELSE '[]'::jsonb END,
          CASE WHEN jsonb_typeof(p->'impacts') = 'array' THEN p->'impacts' ELSE '[]'::jsonb END,
          coalesce((p->>'active')::boolean, true), coalesce((p->>'sort_order')::int, 100))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role_title = EXCLUDED.role_title, tagline = EXCLUDED.tagline, description = EXCLUDED.description,
    photo_url = EXCLUDED.photo_url, price_cents = EXCLUDED.price_cents, period_label = EXCLUDED.period_label, schedule_text = EXCLUDED.schedule_text,
    limits_text = EXCLUDED.limits_text, what_it_does = EXCLUDED.what_it_does, impacts = EXCLUDED.impacts, active = EXCLUDED.active,
    sort_order = EXCLUDED.sort_order, updated_at = now();
END $$;
REVOKE ALL ON FUNCTION public.platform_marketplace_item_save(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_marketplace_item_save(JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_marketplace_item_delete(p_id TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  DELETE FROM public.marketplace_items WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.platform_marketplace_item_delete(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_marketplace_item_delete(TEXT) TO authenticated;

-- Itens de partida (preços fictícios para a Gestão ajustar). Não sobrescreve o que já foi editado.
INSERT INTO public.marketplace_items (id, name, role_title, tagline, description, photo_url, price_cents, period_label, schedule_text, limits_text, what_it_does, impacts, sort_order) VALUES
('luana-pos-expediente', 'Luana Carolina', 'Atendimento pós-expediente', 'Seu comercial continua de pé depois que a equipe vai embora.',
 'A Luana atende os contatos que chegam à noite, no fim de semana e em feriados, com o jeito da sua empresa. Ela responde em segundos, entende o que o cliente quer, preenche a ficha e deixa o lead pronto para a equipe assumir no dia seguinte.',
 'https://isclgcnxzkzdztrwfxng.supabase.co/storage/v1/object/public/media/avatars/1797443271870_c335r4.webp', 45000, 'por mês', 'Fora do horário comercial, fim de semana e feriado', 'Só atendimento pós-expediente',
 '["Responde em segundos, com linguagem natural e o tom da sua empresa","Faz as perguntas certas e preenche a ficha do cliente","Marca visita ou reunião quando o cliente quer avançar","Passa o bastão para a equipe com o resumo completo da conversa"]'::jsonb,
 '["Nenhum contato fica sem resposta fora do horário","Mais leads chegando ao dia seguinte já qualificados","Equipe começa o dia com conversas adiantadas"]'::jsonb, 10),
('sofia-recuperacao', 'Sofia', 'Especialista em recuperação de leads', 'Quem esfriou não é esquecido: ela volta ao cliente até ele responder.',
 'A Sofia só faz uma coisa e faz bem: recuperar leads que pararam de responder. Ela retoma a conversa com mensagens diferentes, em horários diferentes, sem cara de robô insistindo, e devolve para a equipe quem voltou a se interessar.',
 NULL, 60000, 'por mês', 'Ao longo do dia, em horários variados', 'Até 300 recuperações por mês',
 '["Retoma conversas de leads que sumiram","Usa mensagens diferentes a cada tentativa","Respeita horários e limites de tentativas","Entrega ao vendedor quem voltou a responder"]'::jsonb,
 '["Recupera vendas que seriam perdidas","Aproveita leads pagos que ninguém mais acompanhava","Libera a equipe para vender em vez de cobrar resposta"]'::jsonb, 20),
('carol-atendimento', 'Carol Santos', 'Atendimento comercial em horário comercial', 'Atende de 8h às 18h com a agilidade de quem nunca está ocupada.',
 'A Carol é uma atendente comercial completa para o horário de expediente. Ela recebe os contatos, conversa, tira dúvidas, qualifica o lead e conduz até o agendamento, deixando tudo registrado no sistema.',
 'https://isclgcnxzkzdztrwfxng.supabase.co/storage/v1/object/public/media/avatars/1796504733716_tczyas.webp', 50000, 'por mês', 'Das 8h às 18h', 'Até 200 conversas por mês',
 '["Atende os contatos novos em segundos","Qualifica o lead e registra tudo na ficha","Conduz a conversa até o agendamento","Chama a equipe quando a decisão é humana"]'::jsonb,
 '["Tempo de primeira resposta cai para segundos","Funil sempre atualizado sem digitação","Equipe foca nos clientes que mais pesam"]'::jsonb, 30)
ON CONFLICT (id) DO NOTHING;
