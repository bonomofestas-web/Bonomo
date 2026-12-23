-- Os avatares do Marketplace viram modelos de avatar padrao (mesmo id), para a Gestao poder adiciona-los as contas
-- quando vende um servico Plus. Idempotente; nao altera o catalogo da loja.
INSERT INTO public.avatar_templates (id, name, role_title, description, photo_url, area, active, sort_order)
SELECT m.id, m.name, m.role_title, left(m.description, 1000), m.photo_url, 'comercial', true, m.sort_order
FROM public.marketplace_items m
ON CONFLICT (id) DO NOTHING;
