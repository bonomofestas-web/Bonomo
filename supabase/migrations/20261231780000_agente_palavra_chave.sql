-- Palavra-chave que ativa o agente: o cliente escreve uma das palavras configuradas no funil (agent_rules.keyword_agents)
-- e o agente daquele funil assume o lead na hora, sem esperar o Standby. Idempotente.
-- agent_rules.keyword_agents = [{ "agent_id": "<uuid>", "keywords": ["quero agendar", "orcamento"] }]
-- Vale so dentro do funil do lead e do mesmo Master (f5_agent_serves confere conta, atividade e vinculo ao funil).

CREATE OR REPLACE FUNCTION public.f5_agent_norm(p_text text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(lower(translate(COALESCE(p_text, ''),
    'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ', 'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), '\s+', ' ', 'g'))
$$;

CREATE OR REPLACE FUNCTION public.f5_agent_keyword_trigger() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l RECORD; v_rules JSONB; v_item JSONB; v_kw TEXT; v_agent UUID; v_hit TEXT; v_text TEXT; v_state agent_lead_state;
  v_owner UUID; v_owner_name TEXT; v_agent_name TEXT; a RECORD; v_pat TEXT;
BEGIN
  BEGIN
    IF NEW.type <> 'contact' OR NEW.author_id IS NOT NULL OR COALESCE(NEW.title, '') NOT ILIKE '%recebid%' THEN RETURN NEW; END IF;
    IF NEW.timestamp < now() - interval '10 minutes' THEN RETURN NEW; END IF; -- importacao de historico
    v_text := f5_agent_norm(NEW.text);
    IF v_text = '' THEN RETURN NEW; END IF;
    SELECT id, master_id, funnel_id, venue_id, sdr_id INTO l FROM leads WHERE id = NEW.lead_id AND NOT COALESCE(is_archived, false);
    IF l.id IS NULL OR l.master_id IS NULL OR l.funnel_id IS NULL THEN RETURN NEW; END IF;
    SELECT agent_rules -> 'keyword_agents' INTO v_rules FROM commercial_funnels WHERE id = l.funnel_id AND master_id = l.master_id;
    IF v_rules IS NULL OR jsonb_typeof(v_rules) <> 'array' THEN RETURN NEW; END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(v_rules) LOOP
      v_agent := f5_agent_serves(v_item ->> 'agent_id', l.master_id, l.funnel_id);
      CONTINUE WHEN v_agent IS NULL OR jsonb_typeof(v_item -> 'keywords') <> 'array';
      FOR v_kw IN SELECT jsonb_array_elements_text(v_item -> 'keywords') LOOP
        v_kw := f5_agent_norm(v_kw);
        CONTINUE WHEN v_kw = '' OR length(v_kw) > 80;
        v_pat := '(^|[^a-z0-9])' || regexp_replace(v_kw, '([\\.^$*+?()\[\]{}|])', '\\\1', 'g') || '([^a-z0-9]|$)';
        IF v_text ~ v_pat THEN v_hit := v_kw; EXIT; END IF;
      END LOOP;
      EXIT WHEN v_hit IS NOT NULL;
    END LOOP;
    IF v_hit IS NULL THEN RETURN NEW; END IF;

    SELECT * INTO v_state FROM agent_lead_state WHERE lead_id = l.id;
    IF NOT FOUND THEN
      INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
      VALUES (l.id, l.master_id, v_agent, 'human', 'standby', 'palavra_chave') ON CONFLICT (lead_id) DO NOTHING;
      SELECT * INTO v_state FROM agent_lead_state WHERE lead_id = l.id;
    END IF;
    IF v_state.lead_id IS NULL OR v_state.master_id <> l.master_id THEN RETURN NEW; END IF;
    SELECT name INTO v_agent_name FROM collaborators WHERE id = v_agent;

    IF v_state.owner = 'bot' THEN
      -- ja esta com um agente: se for outro, a palavra troca para o agente dela; o mesmo agente segue normalmente
      IF v_state.agent_id IS DISTINCT FROM v_agent THEN
        UPDATE agent_lead_state SET agent_id = v_agent, updated_at = now() WHERE lead_id = l.id;
        UPDATE lead_attendance SET agent_id = v_agent WHERE lead_id = l.id AND funnel_id = l.funnel_id;
        INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
        VALUES (gen_random_uuid(), l.id, l.master_id, 'note', 'Agente trocado por palavra-chave',
                'O cliente escreveu "' || v_hit || '" e o lead passou para ' || COALESCE(v_agent_name, 'o agente') || '.',
                v_agent, COALESCE(v_agent_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'keyword', v_hit));
      END IF;
      RETURN NEW;
    END IF;

    SELECT starter, agent_id INTO a FROM lead_attendance WHERE lead_id = l.id AND funnel_id = l.funnel_id;
    UPDATE agent_lead_state SET agent_id = v_agent, owner = 'bot', state = 'waiting', reason = 'palavra_chave',
           taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, followup_due_at = NULL, followup_until = NULL, followup_guard_until = NULL,
           idle_check_at = now(), since = now(), updated_at = now(),
           prev_sdr_id = l.sdr_id, prev_starter = a.starter, prev_agent_id = a.agent_id
     WHERE lead_id = l.id;

    v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v_agent, l.master_id);
    IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM l.sdr_id THEN
      SELECT name INTO v_owner_name FROM collaborators WHERE id = v_owner;
      UPDATE leads SET sdr_id = v_owner, sdr_name = v_owner_name, assigned_to = v_owner_name WHERE id = l.id AND master_id = l.master_id;
    END IF;
    INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
    VALUES (l.id, l.funnel_id, l.master_id, 'agent', v_agent)
    ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = 'agent', agent_id = excluded.agent_id;

    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
    VALUES (gen_random_uuid(), l.id, l.master_id, 'note', 'Agente de IA assumiu o atendimento',
            'O cliente escreveu a palavra-chave "' || v_hit || '" e o agente ' || COALESCE(v_agent_name, 'de IA') || ' assumiu o lead.',
            v_agent, COALESCE(v_agent_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'keyword', v_hit, 'auto_takeover', true));
    PERFORM f5_agent_enqueue_event(l.id, 'auto_takeover');
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_keyword_trigger: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

-- depois do on_activity e do guard (ordem alfabetica): a palavra vence o prazo do Standby
DROP TRIGGER IF EXISTS trg_f5_agent_zzz_keyword ON public.lead_activities;
CREATE TRIGGER trg_f5_agent_zzz_keyword AFTER INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_keyword_trigger();

NOTIFY pgrst, 'reload schema';
