-- A lista de espaços de trabalho precisa saber qual deles é o da F5 (o da Gestão), para agrupar
-- "sistema" e "Gestão" juntos. Só acrescenta o campo 'space' ao retorno; as regras de acesso não mudam.
create or replace function public.f5_platform_me()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
      'space', coalesce(c.master_id, c.id),
      'owner', c.id = coalesce(c.master_id, c.id) and p.collaborator_id is not null,
      'full', (c.id = coalesce(c.master_id, c.id) and p.collaborator_id is not null) or public.f5_is_platform_director(c.id),
      'areas', coalesce(to_jsonb(p.areas), '["support"]'::jsonb),
      'actions', coalesce(to_jsonb(p.actions), '[]'::jsonb))
  from public.collaborators c
  left join public.platform_admins p on p.collaborator_id = c.id
  where lower(c.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and coalesce(c.active, true)
    and (p.collaborator_id is not null or public.f5_is_platform_director(c.id))
  order by (c.id = coalesce(c.master_id, c.id)) desc, public.f5_is_platform_director(c.id) desc
  limit 1
$$;
revoke all on function public.f5_platform_me() from public, anon;
grant execute on function public.f5_platform_me() to authenticated;
