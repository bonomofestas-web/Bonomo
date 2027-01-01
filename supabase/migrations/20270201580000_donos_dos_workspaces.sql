-- Cartão do workspace: dono (nome e foto), se é o meu e se é o espaço da F5 (Sistema e Gestão).
-- Só devolve os espaços de que a pessoa participa (my_spaces).
DROP FUNCTION IF EXISTS public.my_space_cards();
CREATE OR REPLACE FUNCTION public.my_space_cards()
RETURNS TABLE (space_id uuid, total int, logos text[], owner_name text, owner_avatar text, is_mine boolean, is_f5 boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.space_id, count(v.id)::int,
         COALESCE((array_agg(COALESCE(v.logo_url, '') ORDER BY v.created_at) FILTER (WHERE v.id IS NOT NULL))[1:3], '{}'),
         o.name, o.avatar_url,
         COALESCE(lower(o.email) = lower(auth.jwt() ->> 'email'), false),
         EXISTS (SELECT 1 FROM public.platform_admins p JOIN public.collaborators pc ON pc.id = p.collaborator_id
                 WHERE COALESCE(pc.master_id, pc.id) = m.space_id)
  FROM public.my_spaces() m
  JOIN public.collaborators c ON c.id = m.collaborator_id
  LEFT JOIN LATERAL (
    SELECT x.name, x.avatar_url, x.email FROM public.collaborators x
    WHERE COALESCE(x.master_id, x.id) = m.space_id AND (x.id = m.space_id OR lower(x.role) = 'master')
    ORDER BY (x.id = m.space_id) DESC, x.created_at LIMIT 1
  ) o ON true
  LEFT JOIN public.venues v ON v.master_id::text = m.space_id::text AND (
       lower(c.role) = 'master'
    OR CASE WHEN cardinality(c.venue_ids) > 0 THEN v.id = ANY(c.venue_ids)
            WHEN c.venue_id IS NOT NULL THEN v.id = c.venue_id
            ELSE true END)
  GROUP BY m.space_id, o.name, o.avatar_url, o.email
$$;
REVOKE ALL ON FUNCTION public.my_space_cards() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_space_cards() TO authenticated;
