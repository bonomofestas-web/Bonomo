-- Produção: acentos quebrados nas tarefas da importação de contratos (texto codificado duas vezes).
-- Rode o arquivo inteiro no SQL Editor. Pode rodar mais de uma vez. O texto anterior fica em bkp_tarefas_acentos.
CREATE TABLE IF NOT EXISTS public.bkp_tarefas_acentos (id uuid PRIMARY KEY, linha jsonb NOT NULL, em timestamptz DEFAULT now());
ALTER TABLE public.bkp_tarefas_acentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bkp_tarefas_acentos FROM anon, authenticated;

DO $fix$
DECLARE r record; p record; t text; d text; c text; a text; j text;
BEGIN
  CREATE TEMP TABLE pares (n int, errado text, certo text) ON COMMIT DROP;
  INSERT INTO pares VALUES
    (0,'Ã¢â‚¬â€œ','–'),
    (1,'Ã¢â‚¬â€','—'),
    (2,'Ã¢â‚¬â„¢','’'),
    (3,'Ã¢â‚¬Â¢','•'),
    (4,'Ã¢â‚¬Å“','“'),
    (5,'Ã¢â‚¬Â','”'),
    (6,'Ã¢â‚¬Ëœ','‘'),
    (7,'Ã¢â‚¬Â¦','…'),
    (8,'Ãƒâ‚¬','À'),
    (9,'Ãƒâ€š','Â'),
    (10,'Ãƒâ€ž','Ä'),
    (11,'Ãƒâ€°','É'),
    (12,'Ãƒâ€œ','Ó'),
    (13,'Ãƒâ€™','Ò'),
    (14,'Ãƒâ€','Ô'),
    (15,'Ãƒâ€¢','Õ'),
    (16,'Ãƒâ€¡','Ç'),
    (17,'ÃƒÂ¡','á'),
    (18,'ÃƒÂ ','à'),
    (19,'ÃƒÂ¢','â'),
    (20,'ÃƒÂ£','ã'),
    (21,'ÃƒÂ¤','ä'),
    (22,'ÃƒÂ©','é'),
    (23,'ÃƒÂ¨','è'),
    (24,'ÃƒÂª','ê'),
    (25,'ÃƒÂ«','ë'),
    (26,'ÃƒÂ­','í'),
    (27,'ÃƒÂ¬','ì'),
    (28,'ÃƒÂ®','î'),
    (29,'ÃƒÂ¯','ï'),
    (30,'ÃƒÂ³','ó'),
    (31,'ÃƒÂ²','ò'),
    (32,'ÃƒÂ´','ô'),
    (33,'ÃƒÂµ','õ'),
    (34,'ÃƒÂ¶','ö'),
    (35,'ÃƒÂº','ú'),
    (36,'ÃƒÂ¹','ù'),
    (37,'ÃƒÂ»','û'),
    (38,'ÃƒÂ¼','ü'),
    (39,'ÃƒÂ§','ç'),
    (40,'ÃƒÂ±','ñ'),
    (41,'ÃƒÂ','Á'),
    (42,'ÃƒÆ’','Ã'),
    (43,'ÃƒË†','È'),
    (44,'ÃƒÅ ','Ê'),
    (45,'ÃƒÂ','Í'),
    (46,'ÃƒÅ¡','Ú'),
    (47,'ÃƒÅ“','Ü'),
    (48,'Ã‚Âº','º'),
    (49,'Ã‚Âª','ª'),
    (50,'Ã‚Â°','°'),
    (51,'Ã‚Â·','·');
  FOR r IN SELECT * FROM public.admin_tasks
            WHERE master_id = 'a0000000-0000-0000-0000-000000000001'
              AND concat(title, description, content, created_by_name, custom_properties::text) LIKE '%Ã%' LOOP
    t := r.title; d := r.description; c := r.content; a := r.created_by_name; j := r.custom_properties::text;
    FOR p IN SELECT * FROM pares ORDER BY n LOOP
      t := replace(t, p.errado, p.certo);
      d := replace(d, p.errado, p.certo);
      c := replace(c, p.errado, p.certo);
      a := replace(a, p.errado, p.certo);
      j := replace(j, p.errado, p.certo);
    END LOOP;
    IF (t, d, c, a, j) IS DISTINCT FROM (r.title, r.description, r.content, r.created_by_name, r.custom_properties::text) THEN
      INSERT INTO public.bkp_tarefas_acentos (id, linha) VALUES (r.id, to_jsonb(r)) ON CONFLICT (id) DO NOTHING;
      UPDATE public.admin_tasks SET title = t, description = d, content = c, created_by_name = a, custom_properties = j::jsonb WHERE id = r.id;
    END IF;
  END LOOP;
END $fix$;

-- Conferência: a segunda linha tem que ser 0
SELECT 'tarefas corrigidas' AS item, count(*) AS qtd FROM public.bkp_tarefas_acentos
UNION ALL SELECT 'tarefas ainda com acento quebrado', count(*) FROM public.admin_tasks
 WHERE master_id = 'a0000000-0000-0000-0000-000000000001'
   AND concat(title, description, content, created_by_name, custom_properties::text) LIKE '%Ãƒ%';
