-- Histórico garantido no banco: chegada do lead (origem e responsável inicial), troca de etapa, de SDR e de Especialista.
-- Vale para qualquer caminho (tela, avatar, automação, função do banco). Idempotente; cada linha leva o master_id do lead.
-- Leads importados em lote (import_batch_id) não geram a nota de chegada, para não encher o histórico.

CREATE OR REPLACE FUNCTION public.f5_lead_actor() RETURNS TABLE (actor_id uuid, actor_name text, by_user boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_name text;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_id := public.f5_my_collaborator_id();
    SELECT c.name INTO v_name FROM public.collaborators c WHERE c.id = v_id;
  END IF;
  RETURN QUERY SELECT v_id, COALESCE(v_name, 'Sistema'), (v_id IS NOT NULL);
END $$;
REVOKE ALL ON FUNCTION public.f5_lead_actor() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_stage_label(p_funnel uuid, p_stage text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT upper(COALESCE((SELECT s ->> 'name' FROM commercial_funnels f, jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) s
                          WHERE f.id = p_funnel AND (s ->> 'id') = p_stage LIMIT 1), p_stage, '?'))
$$;
REVOKE ALL ON FUNCTION public.f5_stage_label(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_log_lead_arrival() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a record; v_via text; v_who text;
BEGIN
  IF NEW.import_batch_id IS NOT NULL OR NEW.master_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO a FROM public.f5_lead_actor();
  v_via := COALESCE(NULLIF(NEW.source_name, ''), 'origem não informada')
           || CASE WHEN NEW.ad_source_id IS NOT NULL OR NEW.ad_headline IS NOT NULL OR NEW.ad_ctwa_clid IS NOT NULL THEN ', por tráfego pago (anúncio)' ELSE '' END;
  v_who := CASE WHEN NEW.sdr_name IS NOT NULL AND NEW.sdr_name <> ''
                THEN 'Responsável inicial: SDR ' || NEW.sdr_name || CASE WHEN a.by_user THEN ' (atribuído por ' || a.actor_name || ')' ELSE ' (distribuição automática)' END || '.'
                ELSE 'Ainda sem SDR responsável.' END;
  INSERT INTO public.lead_activities (id, lead_id, master_id, type, title, text, author_name, author_id, timestamp, metadata)
  VALUES (gen_random_uuid(), NEW.id, NEW.master_id, 'note', 'Lead entrou no sistema',
          'Chegou via ' || v_via || '. ' || v_who, a.actor_name, a.actor_id, now(), jsonb_build_object('auto', true, 'kind', 'arrival'));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS z_f5_log_lead_arrival ON public.leads;
CREATE TRIGGER z_f5_log_lead_arrival AFTER INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_log_lead_arrival();

CREATE OR REPLACE FUNCTION public.f5_log_lead_changes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a record; v_how text;
BEGIN
  IF NEW.master_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO a FROM public.f5_lead_actor();
  v_how := CASE WHEN a.by_user THEN ' por ' || a.actor_name || '.' ELSE ' (automático).' END;

  IF NEW.stage IS DISTINCT FROM OLD.stage THEN
    INSERT INTO public.lead_activities (id, lead_id, master_id, type, title, text, author_name, author_id, timestamp, metadata)
    VALUES (gen_random_uuid(), NEW.id, NEW.master_id, 'status_change', 'Etapa alterada',
            public.f5_stage_label(OLD.funnel_id, OLD.stage) || ' → ' || public.f5_stage_label(NEW.funnel_id, NEW.stage),
            a.actor_name, a.actor_id, now(), jsonb_build_object('auto', true, 'kind', 'stage'));
  END IF;

  IF NEW.sdr_id IS DISTINCT FROM OLD.sdr_id THEN
    INSERT INTO public.lead_activities (id, lead_id, master_id, type, title, text, author_name, author_id, timestamp, metadata)
    VALUES (gen_random_uuid(), NEW.id, NEW.master_id, 'assignment', 'Responsável alterado',
            CASE WHEN OLD.sdr_id IS NULL THEN 'SDR definido: ' || COALESCE(NEW.sdr_name, 'sem nome') || '.'
                 WHEN NEW.sdr_id IS NULL THEN 'SDR removido (era ' || COALESCE(OLD.sdr_name, 'sem nome') || ').'
                 ELSE 'SDR alterado de ' || COALESCE(OLD.sdr_name, 'sem nome') || ' para ' || COALESCE(NEW.sdr_name, 'sem nome') || '.' END
              || ' Alterado' || v_how,
            a.actor_name, a.actor_id, now(), jsonb_build_object('auto', true, 'kind', 'sdr'));
  END IF;

  IF NEW.closer_id IS DISTINCT FROM OLD.closer_id THEN
    INSERT INTO public.lead_activities (id, lead_id, master_id, type, title, text, author_name, author_id, timestamp, metadata)
    VALUES (gen_random_uuid(), NEW.id, NEW.master_id, 'assignment', 'Especialista alterado',
            CASE WHEN OLD.closer_id IS NULL THEN 'Especialista definido: ' || COALESCE(NEW.closer_name, 'sem nome') || '.'
                 WHEN NEW.closer_id IS NULL THEN 'Especialista removido (era ' || COALESCE(OLD.closer_name, 'sem nome') || ').'
                 ELSE 'Especialista alterado de ' || COALESCE(OLD.closer_name, 'sem nome') || ' para ' || COALESCE(NEW.closer_name, 'sem nome') || '.' END
              || ' Alterado' || v_how,
            a.actor_name, a.actor_id, now(), jsonb_build_object('auto', true, 'kind', 'closer'));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS z_f5_log_lead_changes ON public.leads;
CREATE TRIGGER z_f5_log_lead_changes AFTER UPDATE OF stage, sdr_id, closer_id ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_log_lead_changes();

-- Evita linha dupla quando a tela ou o avatar também registram a mesma troca: vale a de quem tem nome (a automática cede).
CREATE OR REPLACE FUNCTION public.f5_dedupe_lead_activity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_auto boolean := COALESCE((NEW.metadata ->> 'auto')::boolean, false);
BEGIN
  IF NEW.lead_id IS NULL OR NEW.title NOT IN ('Etapa alterada', 'Responsável alterado', 'Especialista alterado') THEN RETURN NEW; END IF;
  IF v_auto THEN
    -- a automática não entra se já existe a registrada por quem fez a troca
    IF EXISTS (SELECT 1 FROM public.lead_activities x WHERE x.lead_id = NEW.lead_id AND x.title = NEW.title AND x.timestamp > now() - interval '15 seconds'
                AND COALESCE((x.metadata ->> 'auto')::boolean, false) = false AND (NEW.title <> 'Etapa alterada' OR x.text = NEW.text)) THEN
      RETURN NULL;
    END IF;
  ELSE
    -- a de quem fez substitui a automática recém-criada
    DELETE FROM public.lead_activities x WHERE x.lead_id = NEW.lead_id AND x.title = NEW.title AND x.timestamp > now() - interval '15 seconds'
       AND COALESCE((x.metadata ->> 'auto')::boolean, false) = true AND (NEW.title <> 'Etapa alterada' OR x.text = NEW.text);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS a_f5_dedupe_lead_activity ON public.lead_activities;
CREATE TRIGGER a_f5_dedupe_lead_activity BEFORE INSERT ON public.lead_activities FOR EACH ROW EXECUTE FUNCTION public.f5_dedupe_lead_activity();

-- Standby: ao salvar as regras do funil, quem estava fora volta (assumido na mão, avatar fora do ar ou com erro).
CREATE OR REPLACE FUNCTION public.f5_agent_apply_funnel_core(p_master UUID, p_funnel UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_agents UUID[]; v_won TEXT[]; n INTEGER := 0; m INTEGER := 0; r RECORD; v_pick UUID; v_standby BOOLEAN;
BEGIN
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = p_master AND is_agent AND COALESCE(active, true) AND p_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN 0; END IF;
  IF COALESCE((SELECT agent_rules ->> 'monitor_existing' FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master), 'true') = 'false' THEN RETURN 0; END IF;
  v_standby := f5_agent_rule_minutes(p_funnel, 'standby_minutes') IS NOT NULL
    OR lower(COALESCE((SELECT agent_rules ->> 'standby_lock' FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master), '')) = 'true';
  SELECT array_agg(s ->> 'id') INTO v_won FROM commercial_funnels f, jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) s
   WHERE f.id = p_funnel AND f.master_id = p_master
     AND ((s ->> 'id') IN ('deal_closed', 'lost') OR lower(COALESCE(s ->> 'isWon', '')) = 'true' OR lower(COALESCE(s ->> 'isLoss', '')) = 'true');
  FOR r IN SELECT l.id FROM leads l
            WHERE l.master_id = p_master AND l.funnel_id = p_funnel AND NOT COALESCE(l.is_archived, false) AND l.import_batch_id IS NULL
              AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])))
              AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id)
            ORDER BY l.created_at DESC LIMIT 5000 LOOP
    v_pick := f5_agent_pick(p_master, p_funnel);
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (r.id, p_master, v_pick, 'human', 'standby', 'regra_do_funil')
    ON CONFLICT (lead_id) DO NOTHING;
    n := n + 1;
  END LOOP;
  UPDATE agent_lead_state s SET owner = 'human', state = 'standby',
         reason = CASE WHEN s.owner = 'bot' THEN 'etapa_fora_do_agente' ELSE 'regra_do_funil' END,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now()
    FROM leads l
   WHERE s.lead_id = l.id AND l.master_id = p_master AND l.funnel_id = p_funnel AND s.master_id = p_master
     AND NOT COALESCE(l.is_archived, false) AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])))
     AND ((s.owner = 'human' AND s.state = 'human')
          OR (v_standby AND s.owner = 'human' AND s.state = 'needs_human' AND COALESCE(s.reason, '') IN ('bot_fora', 'bot_com_erro', 'avatar_pausado'))
          OR (s.owner = 'bot' AND s.state = 'waiting' AND NOT f5_agent_stage_allowed(l.funnel_id, l.stage)));
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) TO service_role;
