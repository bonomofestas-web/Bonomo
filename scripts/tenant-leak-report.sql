-- Relatório de vazamento entre contas Master (SÓ LEITURA: não altera nada).
-- Rodar no SQL Editor do Supabase de PRODUÇÃO e enviar o resultado. Cada linha com contagem > 0 é um cruzamento
-- entre Masters que precisa de correção. A coluna "exemplos" traz até 20 registros de cada caso.

WITH
vm AS (SELECT id::text AS venue_id, master_id FROM public.venues),
src AS (
  SELECT s.id, s.name, s.status, s.venue_id, s.master_id, v.master_id AS venue_master,
         COALESCE(s.master_id, v.master_id) AS owner
  FROM public.sources s LEFT JOIN vm v ON v.venue_id = s.venue_id
),
fun AS (
  SELECT f.id, f.name, f.venue_id, f.master_id, v.master_id AS venue_master,
         COALESCE(f.master_id, v.master_id) AS owner
  FROM public.commercial_funnels f LEFT JOIN vm v ON v.venue_id = f.venue_id::text
),
lds AS (
  SELECT l.id, l.code, l.name, l.master_id, l.venue_id, l.source_id, l.funnel_id, l.created_at,
         v.master_id AS venue_master, s.owner AS source_owner, s.name AS source_name, f.owner AS funnel_owner
  FROM public.leads l
  LEFT JOIN vm v ON v.venue_id = l.venue_id::text
  LEFT JOIN src s ON s.id = l.source_id
  LEFT JOIN fun f ON f.id = l.funnel_id
)
SELECT 'origem ligada a unidade de outro Master' AS caso, count(*) AS total,
       (SELECT json_agg(x) FROM (SELECT id, name, status, venue_id, master_id, venue_master FROM src WHERE venue_master IS NOT NULL AND master_id IS NOT NULL AND master_id <> venue_master LIMIT 20) x) AS exemplos
FROM src WHERE venue_master IS NOT NULL AND master_id IS NOT NULL AND master_id <> venue_master
UNION ALL
SELECT 'origem WhatsApp sem unidade', count(*),
       (SELECT json_agg(x) FROM (SELECT id, name, status, master_id FROM src WHERE venue_id IS NULL LIMIT 20) x)
FROM src WHERE venue_id IS NULL
UNION ALL
SELECT 'funil ligado a unidade de outro Master', count(*),
       (SELECT json_agg(x) FROM (SELECT id, name, venue_id, master_id, venue_master FROM fun WHERE venue_master IS NOT NULL AND master_id IS NOT NULL AND master_id <> venue_master LIMIT 20) x)
FROM fun WHERE venue_master IS NOT NULL AND master_id IS NOT NULL AND master_id <> venue_master
UNION ALL
SELECT 'lead com Master diferente da unidade', count(*),
       (SELECT json_agg(x) FROM (SELECT id, code, name, master_id, venue_master, created_at FROM lds WHERE venue_master IS NOT NULL AND master_id IS DISTINCT FROM venue_master LIMIT 20) x)
FROM lds WHERE venue_master IS NOT NULL AND master_id IS DISTINCT FROM venue_master
UNION ALL
SELECT 'lead de origem (instância) de outro Master', count(*),
       (SELECT json_agg(x) FROM (SELECT id, code, name, master_id, source_name, source_owner, created_at FROM lds WHERE source_owner IS NOT NULL AND source_owner IS DISTINCT FROM COALESCE(venue_master, master_id) LIMIT 20) x)
FROM lds WHERE source_owner IS NOT NULL AND source_owner IS DISTINCT FROM COALESCE(venue_master, master_id)
UNION ALL
SELECT 'lead em funil de outro Master', count(*),
       (SELECT json_agg(x) FROM (SELECT id, code, name, master_id, funnel_id, funnel_owner, created_at FROM lds WHERE funnel_owner IS NOT NULL AND funnel_owner IS DISTINCT FROM COALESCE(venue_master, master_id) LIMIT 20) x)
FROM lds WHERE funnel_owner IS NOT NULL AND funnel_owner IS DISTINCT FROM COALESCE(venue_master, master_id)
UNION ALL
SELECT 'mensagem de instância de outro Master dentro de lead', count(*),
       (SELECT json_agg(x) FROM (
          SELECT a.lead_id, l.code, l.master_id AS lead_master, s.name AS source_name, s.owner AS source_owner, a.timestamp
          FROM public.lead_activities a JOIN public.leads l ON l.id = a.lead_id JOIN src s ON s.id::text = a.metadata ->> 'senderSourceId'
          WHERE s.owner IS DISTINCT FROM l.master_id LIMIT 20) x)
FROM public.lead_activities a JOIN public.leads l ON l.id = a.lead_id JOIN src s ON s.id::text = a.metadata ->> 'senderSourceId'
WHERE s.owner IS DISTINCT FROM l.master_id
UNION ALL
SELECT 'acesso de contato a unidade de outro Master', count(*),
       (SELECT json_agg(x) FROM (
          SELECT c.id, c.code, c.master_id, cva.venue_id, v.master_id AS venue_master
          FROM public.contact_venue_access cva JOIN public.contacts c ON c.id = cva.contact_id JOIN vm v ON v.venue_id = cva.venue_id::text
          WHERE v.master_id IS DISTINCT FROM c.master_id LIMIT 20) x)
FROM public.contact_venue_access cva JOIN public.contacts c ON c.id = cva.contact_id JOIN vm v ON v.venue_id = cva.venue_id::text
WHERE v.master_id IS DISTINCT FROM c.master_id
UNION ALL
SELECT 'lead ligado a contato de outro Master', count(*),
       (SELECT json_agg(x) FROM (
          SELECT l.id, l.code, l.master_id, c.id AS contact_id, c.master_id AS contact_master
          FROM public.leads l JOIN public.contacts c ON c.id = l.contact_id WHERE c.master_id IS DISTINCT FROM l.master_id LIMIT 20) x)
FROM public.leads l JOIN public.contacts c ON c.id = l.contact_id WHERE c.master_id IS DISTINCT FROM l.master_id
UNION ALL
SELECT 'origens ativas legíveis sem login (policy pública)', count(*), NULL
FROM pg_policies WHERE tablename = 'sources' AND 'anon' = ANY (roles);
