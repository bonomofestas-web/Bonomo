-- Diagnóstico (SÓ LEITURA): por que uma conversa aparece sem histórico.
-- Troque o código do lead na linha abaixo se quiser checar outro. Não altera nada no banco.
WITH alvo AS (
  SELECT l.id, l.code, l.name, l.phone, l.created_at, l.venue_id, l.master_id, l.source_id, l.source_name, l.contact_id,
         right(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g'), 8) AS fone8
  FROM public.leads l
  WHERE l.code = 'LEAD-FKG82J'
),
-- 1. Mensagens gravadas neste lead
msgs AS (
  SELECT count(*) AS total,
         count(*) FILTER (WHERE a.title ILIKE '%recebid%') AS recebidas,
         count(*) FILTER (WHERE a.title ILIKE '%envi%') AS enviadas,
         min(a.timestamp) AS primeira, max(a.timestamp) AS ultima
  FROM public.lead_activities a JOIN alvo ON a.lead_id = alvo.id
  WHERE a.type = 'contact'
),
-- 2. Outros leads/clientes da MESMA conta com o mesmo telefone (o histórico pode estar neles)
gemeos AS (
  SELECT jsonb_agg(jsonb_build_object(
           'code', l2.code, 'name', l2.name, 'criado', l2.created_at, 'unidade', v.name,
           'mensagens', (SELECT count(*) FROM public.lead_activities a2 WHERE a2.lead_id = l2.id AND a2.type = 'contact'),
           'primeira', (SELECT min(a2.timestamp) FROM public.lead_activities a2 WHERE a2.lead_id = l2.id AND a2.type = 'contact')
         ) ORDER BY l2.created_at) AS lista
  FROM public.leads l2 JOIN alvo ON l2.master_id = alvo.master_id
  LEFT JOIN public.venues v ON v.id = l2.venue_id
  WHERE l2.id <> alvo.id AND length(alvo.fone8) = 8
    AND right(regexp_replace(coalesce(l2.phone, ''), '\D', '', 'g'), 8) = alvo.fone8
),
-- 3. Instância de WhatsApp da origem: desde quando está conectada no sistema
origem AS (
  SELECT jsonb_agg(jsonb_build_object('nome', s.name, 'status', s.status, 'criada', s.created_at)) AS lista
  FROM public.sources s JOIN alvo ON s.id = alvo.source_id
)
SELECT
  alvo.code, alvo.name, alvo.phone, alvo.created_at AS lead_criado_em, alvo.source_name AS origem,
  (SELECT name FROM public.venues WHERE id = alvo.venue_id) AS unidade,
  msgs.total AS mensagens_no_lead, msgs.recebidas, msgs.enviadas,
  msgs.primeira AS primeira_mensagem, msgs.ultima AS ultima_mensagem,
  gemeos.lista AS outros_leads_mesmo_telefone,
  origem.lista AS instancia_whatsapp
FROM alvo, msgs, gemeos, origem;
