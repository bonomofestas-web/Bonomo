-- v3.13.3: lead novo nasce sem tipo de evento e sem relacao definida; limpa o padrao dos que estao em Novo Lead. Rodar uma vez.
BEGIN;

ALTER TABLE public.leads ALTER COLUMN event_type DROP DEFAULT;
ALTER TABLE public.leads ALTER COLUMN primary_contact_role DROP DEFAULT;

-- Limpeza somente na conta Bonomo (isolamento entre Masters) e somente na etapa Novo Lead dos funis comerciais
UPDATE public.leads l
   SET event_type = NULLIF(l.event_type, '15 Anos'),
       primary_contact_role = NULLIF(l.primary_contact_role, 'debutante')
  FROM public.commercial_funnels f
 WHERE f.id = l.funnel_id AND f.master_id = l.master_id
   AND l.master_id = 'a0000000-0000-0000-0000-000000000001'
   AND NOT COALESCE(f.is_post_sale, false)
   AND NOT COALESCE(l.is_client, false)
   AND l.stage = 'new_lead'
   AND l.funnel_id <> '7da26063-baa6-4274-9cd6-78710cb58049' -- RLZ FUP fica de fora, a pedido
   AND (l.event_type = '15 Anos' OR l.primary_contact_role = 'debutante');

NOTIFY pgrst, 'reload schema';
COMMIT;
