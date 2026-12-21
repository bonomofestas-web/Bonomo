-- Formulario em 2 etapas (LP -> CRM) e acesso a Central de Gestao por pessoa. Aditiva e idempotente.
-- O lead nasce ao fim da etapa 1 com form_status='filling' (time nao trabalha, sem push/TV/agente) e e liberado
-- ('done') ao fim da etapa 2. O segredo do passo 2 fica em tabela fechada, nunca na linha do lead.
BEGIN;

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS form_status TEXT;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS form_heartbeat_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_leads_form_filling ON public.leads (master_id) WHERE form_status = 'filling';

CREATE TABLE IF NOT EXISTS public.lead_form_sessions (
  token TEXT PRIMARY KEY,
  lead_id UUID NOT NULL REFERENCES public.leads (id) ON DELETE CASCADE,
  master_id UUID NOT NULL,
  source_id UUID,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_lead_form_sessions_lead ON public.lead_form_sessions (lead_id);
ALTER TABLE public.lead_form_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_form_sessions FROM anon, authenticated;

/* ───── "Lead novo" so na liberacao: os gatilhos de insercao ignoram lead em preenchimento ───── */
DROP TRIGGER IF EXISTS trg_f5_agent_on_lead_insert ON public.leads;
CREATE TRIGGER trg_f5_agent_on_lead_insert AFTER INSERT ON public.leads FOR EACH ROW
  WHEN (NEW.form_status IS DISTINCT FROM 'filling') EXECUTE FUNCTION public.f5_agent_on_lead();
DROP TRIGGER IF EXISTS trg_f5_agent_on_lead_standby ON public.leads;
CREATE TRIGGER trg_f5_agent_on_lead_standby AFTER INSERT ON public.leads FOR EACH ROW
  WHEN (NEW.form_status IS DISTINCT FROM 'filling') EXECUTE FUNCTION public.f5_agent_connect_on_insert();
DROP TRIGGER IF EXISTS trg_f5_fiore_lead_insert ON public.leads;
CREATE TRIGGER trg_f5_fiore_lead_insert AFTER INSERT ON public.leads FOR EACH ROW
  WHEN (NEW.form_status IS DISTINCT FROM 'filling') EXECUTE FUNCTION public.f5_fiore_on_lead_insert();
-- Aviso push (so onde a funcao de notificacoes existe)
DO $do$ BEGIN
  IF to_regprocedure('public.f5_push_on_lead()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_f5_push_lead ON public.leads;
    CREATE TRIGGER trg_f5_push_lead AFTER INSERT ON public.leads FOR EACH ROW
      WHEN (NEW.form_status IS DISTINCT FROM 'filling') EXECUTE FUNCTION public.f5_push_on_lead();
  END IF;
END $do$;
DROP TRIGGER IF EXISTS trg_f5_tv_lead ON public.leads;
CREATE TRIGGER trg_f5_tv_lead AFTER INSERT ON public.leads FOR EACH ROW
  WHEN (NEW.form_status IS DISTINCT FROM 'filling') EXECUTE FUNCTION public.f5_tv_on_lead();
DROP TRIGGER IF EXISTS z_f5_agent_link_on_insert ON public.leads;
CREATE TRIGGER z_f5_agent_link_on_insert AFTER INSERT ON public.leads FOR EACH ROW
  WHEN (NEW.form_status IS DISTINCT FROM 'filling') EXECUTE FUNCTION public.f5_agent_link_on_lead();

/* ───── Liberacao (filling -> done): dispara o que seria feito na criacao ───── */
CREATE OR REPLACE FUNCTION public.f5_form_release() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN PERFORM public.f5_push_dispatch('lead', NEW.id, NEW.master_id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_form_release push: %', SQLERRM; END;
  BEGIN
    INSERT INTO public.tv_events (master_id, venue_id, type, ref_id, actor_id, payload)
    VALUES (NEW.master_id, NEW.venue_id, 'new_lead', NEW.id::text, NEW.sdr_id::text, jsonb_build_object('actor_name', NEW.sdr_name, 'client_name', NEW.name))
    ON CONFLICT (master_id, type, ref_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_form_release tv: %', SQLERRM; END;
  BEGIN PERFORM public.f5_fiore_on_lead_insert_row(NEW);
  EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN PERFORM public.f5_agent_assign(NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_form_release assign: %', SQLERRM; END;
  BEGIN PERFORM public.f5_agent_connect(NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_form_release connect: %', SQLERRM; END;
  BEGIN PERFORM public.f5_agent_link_lead(NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_form_release link: %', SQLERRM; END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_form_release() FROM PUBLIC, anon, authenticated;

-- Fiore: mesmo aviso do gatilho de insercao, a partir da linha liberada
CREATE OR REPLACE FUNCTION public.f5_fiore_on_lead_insert_row(l public.leads) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF l.import_batch_id IS NOT NULL OR l.master_id IS NULL THEN RETURN; END IF;
  PERFORM public.f5_fiore_emit(l.master_id, 'lead.created', l.venue_id, l.id::text, jsonb_build_object(
    'lead_id', l.id, 'code', l.code, 'name', l.name, 'source', l.source_name, 'sdr', l.sdr_name, 'event_type', l.event_type,
    'unit', (SELECT v.name FROM public.venues v WHERE v.id = l.venue_id),
    'funnel', (SELECT f.name FROM public.commercial_funnels f WHERE f.id = l.funnel_id)));
EXCEPTION WHEN OTHERS THEN RETURN;
END $$;
REVOKE ALL ON FUNCTION public.f5_fiore_on_lead_insert_row(public.leads) FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_f5_form_release ON public.leads;
CREATE TRIGGER trg_f5_form_release AFTER UPDATE OF form_status ON public.leads FOR EACH ROW
  WHEN (OLD.form_status = 'filling' AND NEW.form_status IS DISTINCT FROM 'filling') EXECUTE FUNCTION public.f5_form_release();

/* ───── Acesso a Central de Gestao por pessoa ─────
   Quem pode mexer: admin da plataforma, ou master/diretor da mesma conta de um admin da plataforma.
   O alvo precisa ser da mesma conta. Nunca concede is_dev. */
CREATE OR REPLACE FUNCTION public.f5_set_platform_access(p_collaborator UUID, p_on BOOLEAN) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me public.collaborators; v_master UUID; v_target public.collaborators;
BEGIN
  SELECT * INTO v_me FROM public.collaborators
   WHERE lower(email) = lower(COALESCE(auth.jwt() ->> 'email', '')) AND COALESCE(active, true) LIMIT 1;
  IF v_me.id IS NULL THEN RAISE EXCEPTION 'Sem permissão.'; END IF;
  v_master := COALESCE(v_me.master_id, v_me.id);
  IF NOT (public.f5_is_platform_admin() OR (
        v_me.role IN ('master', 'diretor')
        AND EXISTS (SELECT 1 FROM public.platform_admins pa JOIN public.collaborators c ON c.id = pa.collaborator_id
                    WHERE COALESCE(c.master_id, c.id) = v_master))) THEN
    RAISE EXCEPTION 'Sem permissão.';
  END IF;
  SELECT * INTO v_target FROM public.collaborators WHERE id = p_collaborator;
  IF v_target.id IS NULL OR COALESCE(v_target.master_id, v_target.id) <> v_master THEN RAISE EXCEPTION 'Sem permissão.'; END IF;
  IF p_on THEN
    INSERT INTO public.platform_admins (collaborator_id) VALUES (p_collaborator) ON CONFLICT DO NOTHING;
  ELSE
    IF p_collaborator = v_me.id THEN RAISE EXCEPTION 'Você não pode tirar o próprio acesso.'; END IF;
    DELETE FROM public.platform_admins WHERE collaborator_id = p_collaborator;
  END IF;
  RETURN p_on;
END $$;
REVOKE ALL ON FUNCTION public.f5_set_platform_access(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_set_platform_access(UUID, BOOLEAN) TO authenticated;

-- Quem da minha conta tem acesso (para a tela de equipe mostrar o interruptor). Vazio para quem nao pode gerir.
CREATE OR REPLACE FUNCTION public.f5_platform_access_list() RETURNS UUID[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me public.collaborators; v_master UUID;
BEGIN
  SELECT * INTO v_me FROM public.collaborators
   WHERE lower(email) = lower(COALESCE(auth.jwt() ->> 'email', '')) AND COALESCE(active, true) LIMIT 1;
  IF v_me.id IS NULL THEN RETURN NULL; END IF;
  v_master := COALESCE(v_me.master_id, v_me.id);
  IF NOT (public.f5_is_platform_admin() OR (v_me.role IN ('master', 'diretor')
        AND EXISTS (SELECT 1 FROM public.platform_admins pa JOIN public.collaborators c ON c.id = pa.collaborator_id
                    WHERE COALESCE(c.master_id, c.id) = v_master))) THEN RETURN NULL; END IF;
  RETURN COALESCE((SELECT array_agg(pa.collaborator_id) FROM public.platform_admins pa JOIN public.collaborators c ON c.id = pa.collaborator_id
                    WHERE COALESCE(c.master_id, c.id) = v_master), '{}');
END $$;
REVOKE ALL ON FUNCTION public.f5_platform_access_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_platform_access_list() TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
