-- Pós-venda: número de um contrato aprovado não vira uma segunda conversa.
-- A mensagem que chega num número sem o contrato encontrado (ex.: subfunil Financeiro) criava uma ficha CLI- solta
-- ao lado do card do contrato. Agora a ficha nasce (ou passa a ficar) vinculada ao card (custom_field_values.linkedClientId),
-- que a tela já sabe juntar numa conversa só. Nada é apagado nem fundido.

-- Card de contrato visível no funil, do mesmo Master e unidade, que tem este número. Sem card visível, não vincula.
create or replace function public.f5_contract_card_for_phone(p_master uuid, p_funnel uuid, p_venue uuid, p_phone text)
returns uuid
language sql
stable
set search_path to 'public'
as $$
  select cl.id
    from public.commercial_funnels f
    join public.contracts c on c.master_id = f.master_id and c.approval_status = 'approved' and c.venue_id = p_venue
    join public.clients cl on cl.id = c.client_id and cl.master_id = c.master_id
   where f.id = p_funnel and f.master_id = p_master
     and (f.is_post_sale or f.category in ('Pós-Venda', 'pos_venda'))
     and public.phone_match_key(p_phone) is not null
     and coalesce(cl.stage, '') <> 'archived'
     and (
       cl.funnel_id = p_funnel
       or (f.parent_funnel_id is not null and f.parent_stage_id is null and exists (
             select 1 from public.contract_funnel_placements p
              where p.contract_id = c.id and p.funnel_id = p_funnel and p.master_id = p_master))
     )
     and (
       public.phone_match_key(cl.payer_phone) = public.phone_match_key(p_phone)
       or public.phone_match_key(c.client_snapshot ->> 'phone') = public.phone_match_key(p_phone)
       or exists (
         select 1 from jsonb_array_elements(case when jsonb_typeof(cl.contacts) = 'array' then cl.contacts else '[]'::jsonb end) ct
          where public.phone_match_key(ct ->> 'phone') = public.phone_match_key(p_phone))
     )
   order by c.created_at desc
   limit 1
$$;

create or replace function public.f5_link_post_sale_lead()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  v_client uuid;
begin
  begin
    v_client := public.f5_contract_card_for_phone(new.master_id, new.funnel_id, new.venue_id, new.phone);
    if v_client is not null and v_client <> new.id then
      new.custom_field_values := coalesce(new.custom_field_values, '{}'::jsonb) || jsonb_build_object('linkedClientId', v_client::text);
    end if;
  exception when others then
    -- o vínculo nunca pode impedir a mensagem de entrar
    raise warning 'f5_link_post_sale_lead: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists trg_f5_link_post_sale_lead on public.leads;
create trigger trg_f5_link_post_sale_lead
  before insert on public.leads
  for each row
  when (new.funnel_id is not null and new.linked_parent_id is null and new.code like 'CLI-%'
        and (new.custom_field_values ->> 'linkedClientId') is null)
  execute function public.f5_link_post_sale_lead();

-- Contrato que entra no funil depois da conversa já existir
create or replace function public.f5_link_loose_leads_on_placement()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  begin
    update public.leads l
       set custom_field_values = coalesce(l.custom_field_values, '{}'::jsonb)
             || jsonb_build_object('linkedClientId', public.f5_contract_card_for_phone(l.master_id, l.funnel_id, l.venue_id, l.phone)::text)
     where l.master_id = new.master_id and l.funnel_id = new.funnel_id and l.code like 'CLI-%'
       and l.linked_parent_id is null and (l.custom_field_values ->> 'linkedClientId') is null
       and public.f5_contract_card_for_phone(l.master_id, l.funnel_id, l.venue_id, l.phone) is not null;
  exception when others then
    raise warning 'f5_link_loose_leads_on_placement: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists trg_f5_link_loose_leads_on_placement on public.contract_funnel_placements;
create trigger trg_f5_link_loose_leads_on_placement
  after insert on public.contract_funnel_placements
  for each row execute function public.f5_link_loose_leads_on_placement();

-- Duplicados que já existem
update public.leads l
   set custom_field_values = coalesce(l.custom_field_values, '{}'::jsonb)
         || jsonb_build_object('linkedClientId', public.f5_contract_card_for_phone(l.master_id, l.funnel_id, l.venue_id, l.phone)::text)
 where l.code like 'CLI-%' and l.funnel_id is not null and l.linked_parent_id is null
   and coalesce(l.is_archived, false) = false
   and (l.custom_field_values ->> 'linkedClientId') is null
   and public.f5_contract_card_for_phone(l.master_id, l.funnel_id, l.venue_id, l.phone) is not null;
