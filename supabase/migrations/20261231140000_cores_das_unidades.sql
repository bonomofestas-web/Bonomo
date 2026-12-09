-- Cor da unidade (venues.calendar_color) passa a ser a cor padrao de tudo que pertence a unidade (funis, selos, eventos, tarefas).
-- Unidades sem cor recebem uma da paleta, por Master, em ordem alfabetica, sem repetir cor ja usada (a mesma regra da tela).
WITH palette(i, c) AS (
  VALUES (1, '#2563EB'), (2, '#059669'), (3, '#EA580C'), (4, '#9333EA'), (5, '#DB2777'), (6, '#0891B2'), (7, '#CA8A04'), (8, '#DC2626')
), used AS (
  SELECT master_id, lower(calendar_color) AS c FROM public.venues WHERE calendar_color IS NOT NULL AND calendar_color <> ''
), free AS (
  SELECT m.master_id, p.c, row_number() OVER (PARTITION BY m.master_id ORDER BY p.i) AS n
    FROM (SELECT DISTINCT master_id FROM public.venues) m CROSS JOIN palette p
   WHERE NOT EXISTS (SELECT 1 FROM used u WHERE u.master_id = m.master_id AND u.c = lower(p.c))
), todo AS (
  SELECT id, master_id, row_number() OVER (PARTITION BY master_id ORDER BY name) AS n,
         count(*) OVER (PARTITION BY master_id) AS total
    FROM public.venues WHERE calendar_color IS NULL OR calendar_color = ''
), pick AS (
  SELECT t.id, COALESCE(
           (SELECT f.c FROM free f WHERE f.master_id = t.master_id AND f.n = ((t.n - 1) % GREATEST((SELECT count(*) FROM free f2 WHERE f2.master_id = t.master_id), 1)) + 1),
           (SELECT p.c FROM palette p WHERE p.i = ((t.n - 1) % 8) + 1)) AS c
    FROM todo t
)
UPDATE public.venues v SET calendar_color = pick.c FROM pick WHERE v.id = pick.id;
