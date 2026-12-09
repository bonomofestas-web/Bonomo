-- A data de criacao do lead e a da PRIMEIRA mensagem dele. Quando uma mensagem mais antiga chega depois da criacao do lead
-- (sincronizacao de historico, entrega atrasada, mensagem enviada pelo celular), a criacao recua para essa mensagem.
-- Leads de importacao em lote mantem a data propria. O valor original fica guardado em lead_created_at_fixes (reversivel).

CREATE TABLE IF NOT EXISTS public.lead_created_at_fixes (
  lead_id UUID PRIMARY KEY REFERENCES public.leads(id) ON DELETE CASCADE,
  master_id UUID,
  old_created_at TIMESTAMPTZ NOT NULL,
  new_created_at TIMESTAMPTZ NOT NULL,
  via TEXT NOT NULL DEFAULT 'gatilho',
  fixed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.lead_created_at_fixes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_created_at_fixes FROM anon, authenticated;
GRANT ALL ON public.lead_created_at_fixes TO service_role;

CREATE OR REPLACE FUNCTION public.f5_lead_created_at_from_message() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old TIMESTAMPTZ; v_master UUID;
BEGIN
  IF NEW.type IS DISTINCT FROM 'contact' OR NEW.lead_id IS NULL OR NEW.timestamp IS NULL THEN RETURN NEW; END IF;
  IF NEW.timestamp < TIMESTAMPTZ '2015-01-01' OR NEW.timestamp > now() + interval '5 minutes' THEN RETURN NEW; END IF;
  SELECT created_at, master_id INTO v_old, v_master FROM public.leads WHERE id = NEW.lead_id AND import_batch_id IS NULL;
  IF v_old IS NULL OR NEW.timestamp >= v_old THEN RETURN NEW; END IF;
  INSERT INTO public.lead_created_at_fixes (lead_id, master_id, old_created_at, new_created_at)
  VALUES (NEW.lead_id, v_master, v_old, NEW.timestamp) ON CONFLICT (lead_id) DO UPDATE SET new_created_at = EXCLUDED.new_created_at, fixed_at = now();
  UPDATE public.leads SET created_at = NEW.timestamp WHERE id = NEW.lead_id AND created_at > NEW.timestamp;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_lead_created_at_from_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_f5_lead_created_at_from_message ON public.lead_activities;
CREATE TRIGGER trg_f5_lead_created_at_from_message AFTER INSERT ON public.lead_activities
  FOR EACH ROW WHEN (NEW.type = 'contact') EXECUTE FUNCTION public.f5_lead_created_at_from_message();

-- Correcao dos leads que ja existem: criacao = primeira mensagem (so quando e mais de 1 minuto anterior)
WITH first_msg AS (
  SELECT a.lead_id, min(a.timestamp) AS t
  FROM public.lead_activities a
  WHERE a.type = 'contact' AND a.timestamp >= TIMESTAMPTZ '2015-01-01' AND a.timestamp <= now() + interval '5 minutes'
  GROUP BY a.lead_id
), todo AS (
  SELECT l.id, l.master_id, l.created_at AS old_at, f.t AS new_at
  FROM public.leads l JOIN first_msg f ON f.lead_id = l.id
  WHERE l.import_batch_id IS NULL AND f.t < l.created_at - interval '1 minute'
), logged AS (
  INSERT INTO public.lead_created_at_fixes (lead_id, master_id, old_created_at, new_created_at, via)
  SELECT id, master_id, old_at, new_at, 'correcao_inicial' FROM todo
  ON CONFLICT (lead_id) DO NOTHING
  RETURNING lead_id
)
UPDATE public.leads l SET created_at = todo.new_at FROM todo WHERE l.id = todo.id;
