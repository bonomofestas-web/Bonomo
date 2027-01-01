-- Logos dos espaços de que a própria pessoa participa, para o seletor de workspaces.
CREATE OR REPLACE FUNCTION public.my_space_logos() RETURNS TABLE (space_id uuid, logo_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.space_id,
         (SELECT v.logo_url FROM public.venues v
           WHERE v.master_id::text = m.space_id::text AND COALESCE(v.logo_url, '') <> ''
           ORDER BY v.created_at LIMIT 1)
  FROM public.my_spaces() m
$$;
REVOKE ALL ON FUNCTION public.my_space_logos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_space_logos() TO authenticated;
