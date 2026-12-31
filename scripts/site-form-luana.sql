-- rótulos da pergunta do formulário do site com o nome da Luana (só na origem de diagnóstico)
UPDATE public.sources s SET configuration = jsonb_set(s.configuration, '{fields}', (
  SELECT jsonb_agg(CASE WHEN f->>'id' = 'cf_quer_avatar' THEN f || jsonb_build_object('label','Você gostaria de ter a Luana, nosso Avatar de IA, atendendo e qualificando 24 horas por dia?') ELSE f END ORDER BY ord)
  FROM jsonb_array_elements(s.configuration->'fields') WITH ORDINALITY AS t(f, ord)))
WHERE s.slug = 'diagnostico' AND s.type = 'form';
