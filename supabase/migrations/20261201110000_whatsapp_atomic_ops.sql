-- ==============================================================================
-- F5 SYSTEM • WHATSAPP: OPERAÇÕES ATÔMICAS DO WEBHOOK
-- Data: 2026-12-01
--
-- Antes o webhook fazia "ler, somar, gravar" em contadores: duas mensagens simultâneas perdiam incremento
-- de não lidas, a roleta entregava dois leads ao mesmo SDR, e um número novo podia virar dois leads no mesmo funil.
--
-- 1) wa_increment_unread(lead, n)         → soma não lidas no próprio banco (UPDATE ... RETURNING).
-- 2) wa_next_round_robin(funil, total)    → avança a roleta e devolve a posição a usar, de forma atômica.
-- 3) wa_insert_lead_if_absent(lead, lid)  → trava por funil + telefone (pg_advisory_xact_lock), confere se o
--                                            lead já existe e só então insere. Não cria índice único: fluxos
--                                            manuais que permitem duplicado (regras de duplicidade) continuam iguais.
-- 4) wa_find_contract_by_phone(master, telefone) → contrato do Master cujo telefone do cliente bate (herança de
--                                            contrato em lead novo). Antes o webhook pedia a coluna inexistente
--                                            contracts.contacts e a herança nunca funcionava.
-- Só o servidor (service role) executa. Idempotente.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.wa_increment_unread(p_lead uuid, p_by integer DEFAULT 1)
RETURNS integer
LANGUAGE sql
SET search_path = public
AS $$
  UPDATE public.leads
     SET unread_count = GREATEST(COALESCE(unread_count, 0) + COALESCE(p_by, 1), 0)
   WHERE id = p_lead
  RETURNING unread_count
$$;

CREATE OR REPLACE FUNCTION public.wa_next_round_robin(p_funnel uuid, p_count integer)
RETURNS integer
LANGUAGE sql
SET search_path = public
AS $$
  -- devolve a posição atual (antiga) e grava a próxima, na mesma instrução
  UPDATE public.commercial_funnels
     SET round_robin_next_index = (COALESCE(round_robin_next_index, 0) + 1) % GREATEST(p_count, 1)
   WHERE id = p_funnel
  RETURNING (round_robin_next_index + GREATEST(p_count, 1) - 1) % GREATEST(p_count, 1)
$$;

CREATE OR REPLACE FUNCTION public.wa_insert_lead_if_absent(p_lead jsonb, p_lid text DEFAULT NULL)
RETURNS TABLE (lead_id uuid, created boolean)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_funnel uuid := NULLIF(p_lead ->> 'funnel_id', '')::uuid;
  v_key text := public.phone_match_key(p_lead ->> 'phone');
  v_existing uuid;
  v_cols text;
  v_new uuid;
BEGIN
  IF v_funnel IS NULL THEN
    RAISE EXCEPTION 'funnel_id obrigatório';
  END IF;

  -- Trava só esta combinação funil + número (ou LID) até o fim da transação
  PERFORM pg_advisory_xact_lock(hashtext('wa_lead:' || v_funnel::text || ':' || COALESCE(v_key, NULLIF(p_lid, ''), p_lead ->> 'phone', '')));

  SELECT l.id INTO v_existing
    FROM public.leads l
   WHERE l.funnel_id = v_funnel
     AND (
       (v_key IS NOT NULL AND public.phone_match_key(l.phone) = v_key)
       OR (NULLIF(p_lid, '') IS NOT NULL AND (l.custom_field_values ->> 'whatsappLid' = p_lid OR l.custom_field_values ->> 'whatsapp_lid' = p_lid))
     )
   ORDER BY l.created_at DESC
   LIMIT 1;

  IF v_existing IS NOT NULL THEN
    RETURN QUERY SELECT v_existing, false;
    RETURN;
  END IF;

  -- Insere só as colunas enviadas (as demais ficam com o valor padrão da tabela)
  SELECT string_agg(format('%I', c.column_name), ', ')
    INTO v_cols
    FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'leads'
     AND p_lead ? c.column_name;

  EXECUTE format('INSERT INTO public.leads (%1$s) SELECT %1$s FROM jsonb_populate_record(NULL::public.leads, $1) RETURNING id', v_cols)
    INTO v_new
    USING p_lead;

  RETURN QUERY SELECT v_new, true;
END;
$$;

CREATE OR REPLACE FUNCTION public.wa_find_contract_by_phone(p_master uuid, p_phone text)
RETURNS TABLE (id uuid, contract_code text, contract_title text)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT c.id, c.contract_code, COALESCE(c.contract_title, c.title)
    FROM public.contracts c
   WHERE c.master_id = p_master
     AND public.phone_match_key(p_phone) IS NOT NULL
     AND public.phone_match_key(c.client_snapshot ->> 'phone') = public.phone_match_key(p_phone)
   ORDER BY c.created_at DESC
   LIMIT 1
$$;

-- Índice para a busca por número dentro do funil (usada a cada mensagem de número novo)
CREATE INDEX IF NOT EXISTS idx_leads_funnel_phone_key ON public.leads (funnel_id, public.phone_match_key(phone));

REVOKE ALL ON FUNCTION public.wa_increment_unread(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.wa_next_round_robin(uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.wa_insert_lead_if_absent(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.wa_find_contract_by_phone(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_find_contract_by_phone(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.wa_increment_unread(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.wa_next_round_robin(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.wa_insert_lead_if_absent(jsonb, text) TO service_role;
