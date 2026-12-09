-- Regras da data de criacao do lead (cada uma vale para uma situacao):
--  1. Lead que chegou por mensagem (WhatsApp): a criacao e a da PRIMEIRA mensagem (gatilho existente, recua se chegar mensagem mais antiga).
--  2. Lead cadastrado pela equipe no sistema: a criacao e o horario do cadastro; mensagens antigas sincronizadas nao mexem nela.
--  3. Lead importado em lote (import_batch_id): vale a data de criacao do arquivo; sem data no arquivo, vale o dia da importacao.
-- Esta migracao tira o caso 2 do gatilho e devolve a data de cadastro dos leads manuais que a correcao anterior recuou.

CREATE OR REPLACE FUNCTION public.f5_lead_created_at_from_message() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old TIMESTAMPTZ; v_master UUID;
BEGIN
  IF NEW.type IS DISTINCT FROM 'contact' OR NEW.lead_id IS NULL OR NEW.timestamp IS NULL THEN RETURN NEW; END IF;
  IF NEW.timestamp < TIMESTAMPTZ '2015-01-01' OR NEW.timestamp > now() + interval '5 minutes' THEN RETURN NEW; END IF;
  SELECT created_at, master_id INTO v_old, v_master FROM public.leads
   WHERE id = NEW.lead_id AND import_batch_id IS NULL AND created_by IS NULL AND created_by_name IS NULL;
  IF v_old IS NULL OR NEW.timestamp >= v_old THEN RETURN NEW; END IF;
  INSERT INTO public.lead_created_at_fixes (lead_id, master_id, old_created_at, new_created_at)
  VALUES (NEW.lead_id, v_master, v_old, NEW.timestamp) ON CONFLICT (lead_id) DO UPDATE SET new_created_at = EXCLUDED.new_created_at, fixed_at = now();
  UPDATE public.leads SET created_at = NEW.timestamp WHERE id = NEW.lead_id AND created_at > NEW.timestamp;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_lead_created_at_from_message() FROM PUBLIC, anon, authenticated;

-- Devolve a data de cadastro dos leads criados pela equipe (o valor original estava guardado em lead_created_at_fixes)
WITH back AS (
  SELECT f.lead_id, f.old_created_at FROM public.lead_created_at_fixes f
  JOIN public.leads l ON l.id = f.lead_id
  WHERE l.import_batch_id IS NULL AND (l.created_by IS NOT NULL OR l.created_by_name IS NOT NULL)
), upd AS (
  UPDATE public.leads l SET created_at = back.old_created_at FROM back WHERE l.id = back.lead_id RETURNING l.id
)
DELETE FROM public.lead_created_at_fixes WHERE lead_id IN (SELECT id FROM upd);
