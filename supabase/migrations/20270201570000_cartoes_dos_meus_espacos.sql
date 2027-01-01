-- Cartão do workspace na escolha: quantos negócios a pessoa acessa em cada um e as 3 primeiras logos.
-- Vale o acesso do vínculo dela: Master vê todos; os demais, só os negócios liberados.
DROP FUNCTION IF EXISTS public.my_space_logos();
CREATE OR REPLACE FUNCTION public.my_space_cards() RETURNS TABLE (space_id uuid, total int, logos text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.space_id, count(v.id)::int,
         COALESCE((array_agg(COALESCE(v.logo_url, '') ORDER BY v.created_at) FILTER (WHERE v.id IS NOT NULL))[1:3], '{}')
  FROM public.my_spaces() m
  JOIN public.collaborators c ON c.id = m.collaborator_id
  LEFT JOIN public.venues v ON v.master_id::text = m.space_id::text AND (
       lower(c.role) = 'master'
    OR CASE WHEN cardinality(c.venue_ids) > 0 THEN v.id = ANY(c.venue_ids)
            WHEN c.venue_id IS NOT NULL THEN v.id = c.venue_id
            ELSE true END)
  GROUP BY m.space_id
$$;
REVOKE ALL ON FUNCTION public.my_space_cards() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_space_cards() TO authenticated;
