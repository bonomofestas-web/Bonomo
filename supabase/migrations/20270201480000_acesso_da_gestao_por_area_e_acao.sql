-- Acesso à Gestão por área e por ação. Negar por padrão:
--   dono da conta de Gestão = tudo; diretor da Gestão = todas as áreas + as ações marcadas;
--   demais = só as áreas e ações marcadas. f5_is_platform_admin() passa a significar "todas as áreas" (dono ou diretor),
--   então tudo que não foi liberado abaixo continua fechado para quem tem acesso parcial. Idempotente.

alter table public.platform_admins add column if not exists areas text[] not null default '{support}';
alter table public.platform_admins add column if not exists actions text[] not null default '{}';

create or replace function public.f5_platform_me()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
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

create or replace function public.f5_is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((public.f5_platform_me() ->> 'full')::boolean, false)
$$;

-- p_area aceita lista ('plans,clients'); 'any' = qualquer acesso à Gestão. p_action: ação perigosa marcada pelo dono.
create or replace function public.f5_platform_can(p_area text, p_action text default null)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select (m ->> 'owner')::boolean or (
      (p_action is null or (m -> 'actions') ? p_action)
      and ((m ->> 'full')::boolean or p_area = 'any' or (m -> 'areas') ?| string_to_array(p_area, ',')))
    from (select public.f5_platform_me() as m) t where m is not null
  ), false)
$$;
revoke all on function public.f5_platform_can(text, text) from public, anon;
grant execute on function public.f5_platform_can(text, text) to authenticated;

create or replace function public.f5_require_platform(p_area text, p_action text default null)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.f5_platform_can(p_area, p_action) then
    raise exception 'Sem permissão. Peça ao responsável pela Gestão para liberar este acesso.' using errcode = '42501';
  end if;
end $$;
revoke all on function public.f5_require_platform(text, text) from public, anon, authenticated;

-- Cada função da Central passa a exigir a área (e a ação) dela. O que não está aqui segue só para dono e diretor.
do $mig$
declare r record; d text; novo text; chamada text;
begin
  for r in select * from (values
    ('platform_support_detail','support',null), ('platform_support_list','support',null), ('platform_support_note','support',null),
    ('platform_support_send','support',null), ('platform_support_set_status','support',null), ('platform_support_set_tags','support',null),
    ('platform_support_auto_message','support',null), ('platform_avatar_provision','support',null), ('platform_avatar_set_status','support',null),
    ('platform_avatar_mark_notified','support',null), ('platform_avatar_ready_info','support',null), ('platform_avatar_set_due','support',null),
    ('platform_avatar_stage_notified','support',null), ('platform_account_avatars','support,accounts',null),
    ('platform_request_update','support',null), ('platform_requests_list','support',null),
    ('platform_avatar_add_template','product',null), ('platform_avatar_template_delete','product',null), ('platform_avatar_template_save','product',null),
    ('platform_avatar_templates','product,support',null), ('platform_beta_feedback','product',null), ('platform_beta_feedback_set','product',null),
    ('platform_coming_soon_delete','product',null), ('platform_coming_soon_items','product',null), ('platform_coming_soon_save','product',null),
    ('platform_marketplace_item_delete','product',null), ('platform_marketplace_item_save','product',null), ('platform_marketplace_items','product',null),
    ('platform_marketplace_orders','product',null), ('platform_marketplace_set_status','product',null),
    ('platform_fiore_mode','product,accounts',null), ('platform_set_fiore_mode','product',null),
    ('platform_accounts','accounts',null), ('platform_accounts_base','accounts,infra',null), ('platform_account_detail','accounts',null),
    ('platform_users','accounts',null), ('platform_users_base','accounts',null), ('platform_online','accounts',null),
    ('platform_set_space_name','accounts',null), ('platform_get_post_sale_mode','accounts',null), ('platform_set_post_sale_mode','accounts',null),
    ('platform_set_space_blocked','accounts','block'), ('platform_set_user_active','accounts','block'),
    ('platform_clients','clients',null), ('platform_save_client','clients',null), ('platform_lookup_client','clients',null),
    ('platform_checkout_client','clients',null), ('platform_client_access','clients',null), ('platform_save_client_access','clients',null),
    ('platform_set_test','clients',null), ('platform_test_state','clients',null), ('platform_set_start','clients',null),
    ('platform_start_state','clients',null), ('platform_start_convert','clients',null), ('platform_coupon_quote','clients,plans',null),
    ('platform_add_payment','clients',null), ('platform_pay_charge','clients',null), ('platform_update_charge','clients',null),
    ('platform_reactivate_account','clients','block'), ('platform_refund','clients','money'), ('platform_delete_payment','clients','money'),
    ('platform_finance','finance',null), ('platform_finance_month','finance',null), ('platform_finance_year','finance',null),
    ('platform_save_entry','finance',null), ('platform_pay_entry','finance',null), ('platform_delete_entry','finance','money'),
    ('platform_plans','plans,clients',null), ('platform_save_plan','plans',null), ('platform_save_plan_features','plans',null),
    ('platform_coupons','plans,clients',null), ('platform_save_coupon','plans',null),
    ('platform_overview','infra',null), ('platform_db_health','infra',null), ('platform_latest_usage','infra',null),
    ('platform_message_errors','infra',null), ('platform_timeseries','infra',null),
    ('platform_deletion_requests','privacy',null), ('platform_legal','privacy',null), ('platform_legal_acceptances','privacy',null),
    ('platform_save_legal','privacy',null),
    ('platform_my_profile','any',null), ('platform_update_my_profile','any',null)
  ) as t(fn, area, acao)
  loop
    chamada := 'public.f5_require_platform(' || quote_literal(r.area) || coalesce(', ' || quote_literal(r.acao), '') || ')';
    for d in select pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn loop
      if d ~ 'f5_require_platform\(' then continue; end if;
      novo := regexp_replace(d, '(public\.)?f5_require_platform_admin\(\)', chamada, 'g');
      if novo = d then raise notice 'sem trava própria: %', r.fn; continue; end if;
      execute novo;
    end loop;
  end loop;
  -- quem tem acesso parcial também salva o próprio perfil
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'platform_update_my_profile';
  execute replace(d, 'AND (id IN (SELECT collaborator_id FROM public.platform_admins) OR public.f5_is_platform_director(id));',
    'AND (id IN (SELECT collaborator_id FROM public.platform_admins) OR public.f5_is_platform_director(id));');
end $mig$;

-- Telas que leem as tabelas direto
drop policy if exists f5_platform_area on public.support_tickets;
create policy f5_platform_area on public.support_tickets for all to authenticated
  using ((select public.f5_platform_can('support'))) with check ((select public.f5_platform_can('support')));
drop policy if exists f5_platform_area on public.support_ticket_messages;
create policy f5_platform_area on public.support_ticket_messages for all to authenticated
  using ((select public.f5_platform_can('support'))) with check ((select public.f5_platform_can('support')));
do $pol$
declare t text;
begin
  foreach t in array array['system_broadcast_announcements', 'system_changelog', 'system_feature_flags'] loop
    execute format('drop policy if exists f5_platform_area on public.%I', t);
    execute format('create policy f5_platform_area on public.%I for all to authenticated using ((select public.f5_platform_can(''product''))) with check ((select public.f5_platform_can(''product'')))', t);
  end loop;
end $pol$;

-- Quem mexe nos acessos: só o dono da conta de Gestão
create or replace function public.f5_platform_team()
returns table (id uuid, name text, email text, director boolean, allowed boolean, areas text[], actions text[])
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := public.f5_current_collaborator_id();
begin
  if v_me is null or not coalesce((public.f5_platform_me() ->> 'owner')::boolean, false)
     or not exists (select 1 from public.platform_admins p where p.collaborator_id = v_me) then return; end if;
  return query
    select c.id, c.name::text, c.email::text, public.f5_is_platform_director(c.id),
           p.collaborator_id is not null or public.f5_is_platform_director(c.id),
           coalesce(p.areas, '{support}'::text[]), coalesce(p.actions, '{}'::text[])
    from public.collaborators c left join public.platform_admins p on p.collaborator_id = c.id
    where c.master_id = v_me and c.id <> v_me and coalesce(c.active, true) and coalesce(c.is_agent, false) = false
    order by c.name;
end $$;
revoke all on function public.f5_platform_team() from public, anon;
grant execute on function public.f5_platform_team() to authenticated;

create or replace function public.f5_platform_access_save(p_collaborator uuid, p_on boolean, p_areas text[], p_actions text[])
returns void language plpgsql security definer set search_path = public as $$
declare v_areas text[]; v_actions text[];
begin
  if not exists (select 1 from public.f5_platform_team() t where t.id = p_collaborator) then raise exception 'Sem permissão.' using errcode = '42501'; end if;
  if not p_on then
    if public.f5_is_platform_director(p_collaborator) then
      raise exception 'Diretor da conta de Gestão entra automaticamente. Para tirar o acesso, mude o cargo.';
    end if;
    delete from public.platform_admins where collaborator_id = p_collaborator;
    return;
  end if;
  select coalesce(array_agg(a), '{}') into v_areas from unnest(coalesce(p_areas, '{support}')) a
   where a in ('support','accounts','clients','finance','plans','product','infra','privacy');
  select coalesce(array_agg(a), '{}') into v_actions from unnest(coalesce(p_actions, '{}')) a
   where a in ('delete_account','block','money');
  insert into public.platform_admins (collaborator_id, areas, actions) values (p_collaborator, v_areas, v_actions)
  on conflict (collaborator_id) do update set areas = excluded.areas, actions = excluded.actions;
end $$;
revoke all on function public.f5_platform_access_save(uuid, boolean, text[], text[]) from public, anon;
grant execute on function public.f5_platform_access_save(uuid, boolean, text[], text[]) to authenticated;

-- Interruptor de Colaboradores: liga só com Suporte; as demais áreas se escolhem na Central
create or replace function public.f5_platform_access_list()
returns uuid[] language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.platform_admins p where p.collaborator_id = public.f5_current_collaborator_id())
     or not coalesce((public.f5_platform_me() ->> 'owner')::boolean, false) then return null; end if;
  return coalesce((select array_agg(t.id) from public.f5_platform_team() t where t.allowed), '{}') || public.f5_current_collaborator_id();
end $$;

create or replace function public.f5_set_platform_access(p_collaborator uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform public.f5_platform_access_save(p_collaborator, p_on, '{support}', '{}');
  return p_on;
end $$;

notify pgrst, 'reload schema';
