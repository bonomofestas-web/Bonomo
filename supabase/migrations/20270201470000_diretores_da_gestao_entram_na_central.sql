-- Diretor da conta de Gestão abre a Central sem precisar do interruptor; deixou de ser diretor, perde o acesso.
-- "Conta de Gestão" = conta cujo dono está em platform_admins. Diretor de qualquer outra conta não muda. Idempotente.

create or replace function public.f5_is_platform_director(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.collaborators c
    join public.platform_admins dono on dono.collaborator_id = c.master_id
    where c.id = p_id and c.master_id <> c.id and coalesce(c.active, true) and coalesce(c.is_agent, false) = false
      and (lower(c.role) in ('diretor', 'diretoria') or exists (
        select 1 from jsonb_array_elements_text(case when jsonb_typeof(c.permissions) = 'array' then c.permissions else '[]'::jsonb end) p(v)
        where p.v like 'jobrole:diretoria:%'))
  )
$$;
revoke all on function public.f5_is_platform_director(uuid) from public, anon, authenticated;

create or replace function public.f5_is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.collaborators c
    where lower(c.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and coalesce(c.active, true)
      and (exists (select 1 from public.platform_admins p where p.collaborator_id = c.id) or public.f5_is_platform_director(c.id))
  )
$$;

-- A lista de acessos mostra os diretores ligados; o interruptor não desliga diretor (o cargo manda); e o diretor salva o próprio perfil
do $mig$
declare d text; novo text;
begin
  select pg_get_functiondef('public.f5_platform_access_list()'::regprocedure) into d;
  if position('f5_is_platform_director' in d) = 0 then
    novo := replace(d, 'RETURN COALESCE((SELECT array_agg(pa.collaborator_id) FROM public.platform_admins pa JOIN public.collaborators c ON c.id = pa.collaborator_id
                    WHERE COALESCE(c.master_id, c.id) = v_master), ''{}'');',
      'RETURN COALESCE((SELECT array_agg(c.id) FROM public.collaborators c WHERE COALESCE(c.master_id, c.id) = v_master
                    AND (EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = c.id) OR public.f5_is_platform_director(c.id))), ''{}'');');
    if novo = d then raise exception 'f5_platform_access_list mudou: ajuste a migração'; end if;
    execute novo;
  end if;

  select pg_get_functiondef('public.f5_set_platform_access(uuid,boolean)'::regprocedure) into d;
  if position('f5_is_platform_director' in d) = 0 then
    novo := replace(d, '  IF p_on THEN', '  IF NOT p_on AND public.f5_is_platform_director(p_collaborator) THEN
    RAISE EXCEPTION ''Diretor da conta de Gestão entra automaticamente. Para tirar o acesso, mude o cargo.'';
  END IF;
  IF p_on THEN');
    if novo = d then raise exception 'f5_set_platform_access mudou: ajuste a migração'; end if;
    execute novo;
  end if;

  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'platform_update_my_profile';
  if position('f5_is_platform_director' in d) = 0 then
    novo := replace(d, 'AND id IN (SELECT collaborator_id FROM public.platform_admins);',
      'AND (id IN (SELECT collaborator_id FROM public.platform_admins) OR public.f5_is_platform_director(id));');
    if novo = d then raise exception 'platform_update_my_profile mudou: ajuste a migração'; end if;
    execute novo;
  end if;
end $mig$;

-- O interruptor vale para o espaço ABERTO e só dentro da conta de Gestão (conta de cliente nunca ganha a chave)
do $mig$
declare d text; novo text; f text;
begin
  foreach f in array array['public.f5_platform_access_list()', 'public.f5_set_platform_access(uuid,boolean)'] loop
    select pg_get_functiondef(f::regprocedure) into d;
    if position('f5_current_collaborator_id' in d) = 0 then
      novo := replace(d, 'WHERE lower(email) = lower(COALESCE(auth.jwt() ->> ''email'', '''')) AND COALESCE(active, true) LIMIT 1;',
                         'WHERE id = public.f5_current_collaborator_id() AND COALESCE(active, true);');
      novo := replace(novo, 'v_master := COALESCE(v_me.master_id, v_me.id);', 'v_master := COALESCE(v_me.master_id, v_me.id);
  IF NOT EXISTS (SELECT 1 FROM public.platform_admins dono WHERE dono.collaborator_id = v_master) THEN
    ' || case when f like '%access_list%' then 'RETURN NULL;' else 'RAISE EXCEPTION ''Sem permissão.'';' end || '
  END IF;');
      if position('f5_current_collaborator_id' in novo) = 0 or position('dono.collaborator_id' in novo) = 0 then raise exception '% mudou: ajuste a migração', f; end if;
      execute novo;
    end if;
  end loop;
end $mig$;

notify pgrst, 'reload schema';
