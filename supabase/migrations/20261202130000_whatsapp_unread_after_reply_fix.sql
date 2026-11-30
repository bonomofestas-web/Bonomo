-- WhatsApp: mensagem enviada por nós (sistema, celular ou WhatsApp Web) é resposta e marca como visto tudo o que
-- veio antes. Até aqui o webhook não zerava as não lidas quando a resposta saía pelo celular/Web, e as conversas
-- ficavam com o contador "pendente" mesmo já respondidas.
-- Correção dos dados: para cada lead com não lidas, conta só as mensagens recebidas DEPOIS da última mensagem
-- nossa. Leads sem nenhuma mensagem nossa ficam como estão. Idempotente (pode rodar de novo sem efeito).

WITH pend AS (
  SELECT l.id, COALESCE(l.unread_count, 0) AS unread
  FROM public.leads l
  WHERE COALESCE(l.unread_count, 0) > 0
),
last_reply AS (
  SELECT a.lead_id, max(a.timestamp) AS at
  FROM public.lead_activities a
  JOIN pend p ON p.id = a.lead_id
  WHERE a.type = 'contact'
    AND (a.title ILIKE '%enviad%' OR a.title ILIKE 'contato compartilhado%')
  GROUP BY a.lead_id
),
incoming_after AS (
  SELECT r.lead_id, count(a.*) AS n
  FROM last_reply r
  LEFT JOIN public.lead_activities a
    ON a.lead_id = r.lead_id
   AND a.type = 'contact'
   AND (a.title ILIKE '%recebid%')
   AND a.timestamp > r.at
  GROUP BY r.lead_id
)
UPDATE public.leads l
SET unread_count = LEAST(p.unread, i.n)
FROM pend p
JOIN incoming_after i ON i.lead_id = p.id
WHERE l.id = p.id
  AND LEAST(p.unread, i.n) <> p.unread;
