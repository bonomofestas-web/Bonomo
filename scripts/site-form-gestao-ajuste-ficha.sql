-- Conta da F5 (Gestao): Segmento passa a ser uma escolha so e as respostas do formulario ficam numa secao propria da ficha.
UPDATE public.commercial_funnels f
SET custom_fields = (
  SELECT jsonb_agg(
    CASE WHEN c->>'id' = 'segmento' THEN jsonb_set(c, '{type}', '"select"') ELSE c END || '{"section":"form"}'::jsonb
    ORDER BY ord)
  FROM jsonb_array_elements(f.custom_fields) WITH ORDINALITY AS t(c, ord))
WHERE f.name = 'Lead Site' AND f.master_id = '51e86118-5f27-4fa6-93de-fe018f1a8b17' AND jsonb_array_length(f.custom_fields) > 0;

UPDATE public.sources s
SET configuration = jsonb_set(s.configuration, '{fields}', (
  SELECT jsonb_agg(CASE WHEN fld->>'id' = 'cf_segmento' THEN jsonb_set(fld, '{type}', '"select"') ELSE fld END ORDER BY ord)
  FROM jsonb_array_elements(s.configuration->'fields') WITH ORDINALITY AS t(fld, ord)))
WHERE s.slug = 'diagnostico' AND s.type = 'form' AND jsonb_typeof(s.configuration->'fields') = 'array';
