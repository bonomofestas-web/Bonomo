-- Venda adicional (upsell): entra no plano de pagamento do contrato e gera a tarefa de anexar o aditivo.
-- Vale para qualquer origem (tela do chat, ficha, avatar), porque o gatilho olha a própria ficha do cliente.
create or replace function public.f5_sync_upsell_receivables() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_contract record;
  v_sale jsonb; v_old jsonb; v_item jsonb; v_items jsonb;
  v_id text; v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_ids uuid[]; v_who uuid[];
  v_value numeric; v_left numeric; v_part numeric;
  v_n int; v_i int; v_seq int; v_kept int;
  v_status text; v_method text; v_first date; v_paid_now boolean; v_rec uuid;
  v_money text[] := array['value','title','paymentStatus','paymentMethod','installmentsCount','firstDueDate','saleDate','schedule'];
begin
  if new.upsell_sales is not distinct from old.upsell_sales then return new; end if;

  select id, contact_id, venue_id, event_date, lead_id into v_contract from contracts
   where master_id = new.master_id and approval_status in ('approved', 'completed')
     and (id = new.contract_id or (new.contract_id is null and client_id = new.id))
   order by created_at desc limit 1;

  -- só as vendas novas, alteradas ou apagadas: as antigas não são lançadas de surpresa
  for v_id in
    select coalesce(n.s->>'id', o.s->>'id')
      from (select s from jsonb_array_elements(coalesce(new.upsell_sales, '[]'::jsonb)) s) n
      full join (select s from jsonb_array_elements(coalesce(old.upsell_sales, '[]'::jsonb)) s) o on n.s->>'id' = o.s->>'id'
     where n.s is distinct from o.s
  loop
    continue when v_id is null;
    v_sale := null; v_old := null;
    select s into v_sale from jsonb_array_elements(coalesce(new.upsell_sales, '[]'::jsonb)) s where s->>'id' = v_id limit 1;
    select s into v_old from jsonb_array_elements(coalesce(old.upsell_sales, '[]'::jsonb)) s where s->>'id' = v_id limit 1;

    -- Tarefa do aditivo: nasce com a venda, segue o responsável e fecha quando o arquivo é anexado
    select array_agg(c.id) into v_who from collaborators c
     where c.id = case when v_sale->>'responsibleId' ~* v_uuid then (v_sale->>'responsibleId')::uuid end;
    if v_sale is null then
      delete from admin_tasks where master_id = new.master_id and custom_properties->>'upsellId' = v_id and status <> 'completed';
    elsif v_old is null and v_sale->'additive' is null then
      insert into admin_tasks (id, master_id, venue_id, lead_id, title, description, due_date, status, type, assigned_to_ids, created_by_name, custom_properties)
      values (gen_random_uuid(), new.master_id, coalesce(v_contract.venue_id, new.venue_id), v_contract.lead_id,
              left('Anexar aditivo: ' || coalesce(v_sale->>'title', 'venda adicional') || ' (' || coalesce(new.name, 'cliente') || ')', 200),
              'Venda adicional registrada. Anexe o aditivo em Contratos, aba Aditivos.',
              (now() at time zone 'America/Sao_Paulo')::date + 2, 'todo', 'general', coalesce(v_who, '{}'), 'F5 System',
              jsonb_strip_nulls(jsonb_build_object('masterId', new.master_id, 'clientId', new.id, 'clientName', new.name,
                                                   'leadId', v_contract.lead_id, 'upsellId', v_id, 'kind', 'aditivo')));
    elsif v_sale->'additive' is not null and v_old->'additive' is null then
      update admin_tasks set status = 'completed', completed_at = now()
       where master_id = new.master_id and custom_properties->>'upsellId' = v_id and status <> 'completed';
    elsif v_sale->>'responsibleId' is distinct from v_old->>'responsibleId' and v_who is not null then
      update admin_tasks set assigned_to_ids = v_who
       where master_id = new.master_id and custom_properties->>'upsellId' = v_id and status <> 'completed';
    end if;

    -- Plano de pagamento: só quando há contrato aprovado e mudou algo de dinheiro (anexar o aditivo não refaz parcelas)
    continue when v_contract.id is null;
    continue when v_sale is not null and v_old is not null
      and (select bool_and((v_sale->k) is not distinct from (v_old->k)) from unnest(v_money) k);

    -- refaz o que ainda não tem dinheiro, e o que o próprio sistema deu como pago no ato; baixa feita por pessoa fica
    select array_agg(r.id) into v_ids from fin_receivables r
     where r.master_id = new.master_id and r.contract_id = v_contract.id and r.source = 'upsell'
       and r.import_key like 'upsell:' || v_id || ':%'
       and (r.import_key like '%:ato'
            or (r.paid_amount = 0 and not exists (select 1 from fin_transactions t where t.receivable_id = r.id)));
    if v_ids is not null then
      delete from fin_transactions where master_id = new.master_id and receivable_id = any (v_ids);
      delete from fin_receivables where master_id = new.master_id and id = any (v_ids);
    end if;
    continue when v_sale is null;

    select coalesce(sum(amount), 0), count(*), coalesce(max(seq), 0) into v_left, v_kept, v_seq
      from fin_receivables where master_id = new.master_id and contract_id = v_contract.id and source = 'upsell'
       and import_key like 'upsell:' || v_id || ':%';
    v_value := round(coalesce((v_sale->>'value')::numeric, 0), 2);
    v_left := v_value - v_left;
    continue when v_left <= 0;

    v_status := coalesce(v_sale->>'paymentStatus', 'pendente');
    v_paid_now := v_status = 'pago';
    v_first := coalesce(nullif(v_sale->>'firstDueDate', ''), nullif(v_sale->>'saleDate', ''), current_date::text)::date;

    -- plano montado na tela (sinal, entrada, parcelas, cartão...): lança item a item
    if not v_paid_now and jsonb_typeof(v_sale->'schedule') = 'array' then
      select jsonb_agg(i order by o) into v_items from jsonb_array_elements(v_sale->'schedule') with ordinality t(i, o)
       where not exists (select 1 from fin_receivables r where r.master_id = new.master_id and r.contract_id = v_contract.id
          and r.source = 'upsell' and r.import_key like 'upsell:' || v_id || ':%'
          and r.kind = i->>'kind' and r.seq = (i->>'seq')::int);
    else
      v_n := case when v_status = 'parcelado' then greatest(1, least(60, coalesce((v_sale->>'installmentsCount')::int, 1)) - v_kept) else 1 end;
      select jsonb_agg(jsonb_build_object('kind', 'parcela', 'seq', v_seq + g, 'totalSeq', v_seq + v_n,
               'dueDate', (v_first + make_interval(months => g - 1))::date,
               'amount', round(v_left / v_n, 2), 'paymentMethod', v_sale->>'paymentMethod') order by g)
        into v_items from generate_series(1, v_n) g;
    end if;

    v_n := coalesce(jsonb_array_length(v_items), 0);
    for v_i in 1 .. v_n loop
      v_item := v_items->(v_i - 1);
      -- a última absorve os centavos, para a soma bater com o valor da venda
      v_part := case when v_i = v_n then v_left else least(v_left, round(coalesce((v_item->>'amount')::numeric, 0), 2)) end;
      continue when v_part <= 0;
      v_left := v_left - v_part;
      v_method := case
        when v_item->>'paymentMethod' ilike '%pix%' then 'pix'
        when v_item->>'paymentMethod' ilike '%cart%' then 'cartao_credito'
        when v_item->>'paymentMethod' ilike '%boleto%' then 'boleto'
        when v_item->>'paymentMethod' ilike '%transfer%' then 'transferencia'
        when v_item->>'paymentMethod' ilike '%dinheiro%' then 'dinheiro' end;
      v_rec := gen_random_uuid();
      insert into fin_receivables (id, master_id, venue_id, contract_id, client_id, contact_id, kind, seq, total_seq, due_date, due_rule,
                                   amount, paid_amount, status, payment_method, installments, terminal_id, competence_date, notes, source, import_key)
      values (v_rec, new.master_id, coalesce(v_contract.venue_id, new.venue_id), v_contract.id, new.id, v_contract.contact_id,
              v_item->>'kind', (v_item->>'seq')::int, (v_item->>'totalSeq')::int, nullif(v_item->>'dueDate', '')::date,
              case when jsonb_typeof(v_item->'dueRule') = 'object' then v_item->'dueRule' end,
              v_part, case when v_paid_now then v_part else 0 end, case when v_paid_now then 'pago' else 'pendente' end,
              v_method, (v_item->>'installments')::int,
              (select t.id from fin_card_terminals t where t.master_id = new.master_id and t.id::text = v_item->>'terminalId'),
              v_contract.event_date, left(coalesce(v_sale->>'title', 'Venda adicional'), 120), 'upsell',
              'upsell:' || v_id || ':' || v_rec || case when v_paid_now then ':ato' else '' end);
      if v_paid_now then
        insert into fin_transactions (master_id, venue_id, direction, tx_date, kind, gross_amount, fee_amount, method, receivable_id, contract_id, description)
        values (new.master_id, coalesce(v_contract.venue_id, new.venue_id), 'in', v_first, 'recebimento', v_part, 0, v_method, v_rec, v_contract.id,
                'Venda adicional paga no ato: ' || left(coalesce(v_sale->>'title', ''), 120));
      end if;
    end loop;
  end loop;
  return new;
end $$;

drop trigger if exists trg_f5_upsell_plan on public.clients;
create trigger trg_f5_upsell_plan after update of upsell_sales on public.clients
  for each row execute function public.f5_sync_upsell_receivables();
revoke all on function public.f5_sync_upsell_receivables() from public, anon, authenticated;
