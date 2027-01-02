-- Subfunil de etapa herda do funil principal: avatares, regras dos avatares e equipe. O número do principal já vem
-- ligado quando o subfunil é criado (dá para desmarcar). O que o subfunil tiver a mais continua.
-- Subfunil de funil inteiro (pós-venda) não herda: tem caixa de entrada e avatares próprios. Idempotente.

-- No subfunil: copia as regras do principal e, ao ser ligado, soma a equipe e liga o número
CREATE OR REPLACE FUNCTION public.f5_subfunnel_inherit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.commercial_funnels%ROWTYPE; v_linked BOOLEAN; v_ids JSONB;
BEGIN
  IF NEW.parent_funnel_id IS NULL OR NEW.parent_stage_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO p FROM commercial_funnels WHERE id = NEW.parent_funnel_id AND master_id = NEW.master_id;
  IF p.id IS NULL THEN RETURN NEW; END IF;

  NEW.agent_rules := p.agent_rules;
  -- o avatar que assume na etapa onde o subfunil mora também assume nas etapas dele
  IF (p.agent_rules -> 'takeover_stages') ? NEW.parent_stage_id THEN
    NEW.agent_rules := jsonb_set(p.agent_rules, '{takeover_stages}', (
      SELECT jsonb_agg(DISTINCT x) FROM (
        SELECT jsonb_array_elements_text(p.agent_rules -> 'takeover_stages') AS x
        UNION ALL
        SELECT s ->> 'id' FROM jsonb_array_elements(COALESCE(NEW.stages, '[]'::jsonb)) s
         WHERE COALESCE(s ->> 'isWon', 'false') <> 'true' AND COALESCE(s ->> 'isLoss', 'false') <> 'true'
      ) t WHERE x IS NOT NULL));
  END IF;
  NEW.agent_auto_activate := p.agent_auto_activate;
  NEW.agent_shift_open := p.agent_shift_open;

  v_linked := TG_OP = 'INSERT';
  IF TG_OP = 'UPDATE' THEN v_linked := OLD.parent_funnel_id IS DISTINCT FROM NEW.parent_funnel_id; END IF;
  IF v_linked THEN
    NEW.team_member_ids := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(NEW.team_member_ids, '{}') || COALESCE(p.team_member_ids, '{}')) x);
    NEW.closer_ids := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(NEW.closer_ids, '{}') || COALESCE(p.closer_ids, '{}')) x);
    NEW.assigned_sdr_ids := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(NEW.assigned_sdr_ids, '{}') || COALESCE(p.assigned_sdr_ids, '{}')) x);
    IF TG_OP = 'UPDATE' OR NOT COALESCE(NEW.duplicate_rule_config ? '_parentSourceIds', false) THEN
      SELECT jsonb_agg(s.id::text) INTO v_ids FROM sources s WHERE s.master_id = NEW.master_id AND s.funnel_id = p.id::text;
      IF v_ids IS NOT NULL THEN
        NEW.duplicate_rule_config := COALESCE(NEW.duplicate_rule_config, '{}'::jsonb) || jsonb_build_object('_parentSourceIds', v_ids);
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS g_f5_subfunnel_inherit ON public.commercial_funnels;
CREATE TRIGGER g_f5_subfunnel_inherit BEFORE INSERT OR UPDATE ON public.commercial_funnels
  FOR EACH ROW EXECUTE FUNCTION public.f5_subfunnel_inherit();

-- Subfunil recém-ligado recebe os avatares do principal
CREATE OR REPLACE FUNCTION public.f5_subfunnel_link_agents() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.parent_funnel_id IS NULL OR NEW.parent_stage_id IS NULL THEN RETURN NEW; END IF;
  UPDATE collaborators SET agent_funnel_ids = agent_funnel_ids || NEW.id
   WHERE master_id = NEW.master_id AND is_agent AND NEW.parent_funnel_id = ANY (agent_funnel_ids) AND NOT NEW.id = ANY (agent_funnel_ids);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS h_f5_subfunnel_link_agents ON public.commercial_funnels;
CREATE TRIGGER h_f5_subfunnel_link_agents AFTER INSERT OR UPDATE OF parent_funnel_id, parent_stage_id ON public.commercial_funnels
  FOR EACH ROW EXECUTE FUNCTION public.f5_subfunnel_link_agents();

-- Mudou no principal, muda nos subfunis dele (equipe: entra quem entrou, sai quem saiu)
CREATE OR REPLACE FUNCTION public.f5_subfunnel_propagate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.parent_funnel_id IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.agent_rules IS NOT DISTINCT FROM OLD.agent_rules AND NEW.agent_auto_activate IS NOT DISTINCT FROM OLD.agent_auto_activate
     AND NEW.agent_shift_open IS NOT DISTINCT FROM OLD.agent_shift_open AND NEW.team_member_ids IS NOT DISTINCT FROM OLD.team_member_ids
     AND NEW.closer_ids IS NOT DISTINCT FROM OLD.closer_ids AND NEW.assigned_sdr_ids IS NOT DISTINCT FROM OLD.assigned_sdr_ids THEN RETURN NEW; END IF;
  UPDATE commercial_funnels f SET
    agent_rules = f.agent_rules,  -- o gatilho do subfunil reescreve a partir do principal
    team_member_ids = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(f.team_member_ids, '{}') || COALESCE(NEW.team_member_ids, '{}')) x
                            WHERE x = ANY (COALESCE(NEW.team_member_ids, '{}')) OR NOT x = ANY (COALESCE(OLD.team_member_ids, '{}'))),
    closer_ids = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(f.closer_ids, '{}') || COALESCE(NEW.closer_ids, '{}')) x
                       WHERE x = ANY (COALESCE(NEW.closer_ids, '{}')) OR NOT x = ANY (COALESCE(OLD.closer_ids, '{}'))),
    assigned_sdr_ids = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(f.assigned_sdr_ids, '{}') || COALESCE(NEW.assigned_sdr_ids, '{}')) x
                             WHERE x = ANY (COALESCE(NEW.assigned_sdr_ids, '{}')) OR NOT x = ANY (COALESCE(OLD.assigned_sdr_ids, '{}')))
  WHERE f.parent_funnel_id = NEW.id AND f.master_id = NEW.master_id AND f.parent_stage_id IS NOT NULL;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS y_f5_subfunnel_propagate ON public.commercial_funnels;
CREATE TRIGGER y_f5_subfunnel_propagate AFTER UPDATE ON public.commercial_funnels
  FOR EACH ROW EXECUTE FUNCTION public.f5_subfunnel_propagate();

-- Avatar: quem atende o principal atende os subfunis; tirado do principal, sai deles
CREATE OR REPLACE FUNCTION public.f5_subfunnel_agents() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ids uuid[]; v_removed uuid[] := '{}';
BEGIN
  IF NOT COALESCE(NEW.is_agent, false) THEN RETURN NEW; END IF;
  v_ids := COALESCE(NEW.agent_funnel_ids, '{}');
  IF TG_OP = 'UPDATE' THEN
    v_removed := ARRAY(SELECT x FROM unnest(COALESCE(OLD.agent_funnel_ids, '{}')) x WHERE NOT x = ANY (v_ids));
  END IF;
  v_ids := ARRAY(SELECT t.x FROM unnest(v_ids) WITH ORDINALITY t(x, n)
                  WHERE NOT EXISTS (SELECT 1 FROM commercial_funnels f WHERE f.id = t.x AND f.parent_stage_id IS NOT NULL AND f.parent_funnel_id = ANY (v_removed))
                  ORDER BY t.n);
  v_ids := v_ids || ARRAY(SELECT f.id FROM commercial_funnels f
                           WHERE f.master_id = NEW.master_id AND f.parent_stage_id IS NOT NULL AND f.parent_funnel_id = ANY (v_ids) AND NOT f.id = ANY (v_ids));
  NEW.agent_funnel_ids := v_ids;
  NEW.agent_funnel_id := v_ids[1];
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_subfunnel_agents ON public.collaborators;
CREATE TRIGGER trg_f5_subfunnel_agents BEFORE INSERT OR UPDATE OF agent_funnel_ids, agent_funnel_id ON public.collaborators
  FOR EACH ROW EXECUTE FUNCTION public.f5_subfunnel_agents();

-- Padroniza os subfunis que já existem
UPDATE public.commercial_funnels f SET
  agent_rules = f.agent_rules,
  team_member_ids = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(f.team_member_ids, '{}') || COALESCE(p.team_member_ids, '{}')) x),
  closer_ids = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(f.closer_ids, '{}') || COALESCE(p.closer_ids, '{}')) x),
  assigned_sdr_ids = ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(f.assigned_sdr_ids, '{}') || COALESCE(p.assigned_sdr_ids, '{}')) x)
FROM public.commercial_funnels p
WHERE p.id = f.parent_funnel_id AND p.master_id = f.master_id AND f.parent_stage_id IS NOT NULL;

UPDATE public.collaborators c SET agent_funnel_ids = c.agent_funnel_ids
 WHERE c.is_agent AND EXISTS (SELECT 1 FROM public.commercial_funnels f
   WHERE f.master_id = c.master_id AND f.parent_stage_id IS NOT NULL AND f.parent_funnel_id = ANY (c.agent_funnel_ids) AND NOT f.id = ANY (c.agent_funnel_ids));

NOTIFY pgrst, 'reload schema';
