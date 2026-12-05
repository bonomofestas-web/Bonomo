-- v3.13.3: envio do agente de IA nunca vira "mensagem do celular". Idempotente.
BEGIN;

CREATE OR REPLACE FUNCTION public.f5_skip_agent_echo() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.author_id IS NULL AND NEW.metadata->>'track_source' = 'f5_system' AND (
       starts_with(COALESCE(NEW.metadata->>'track_id', ''), 'agent_')
       OR EXISTS (SELECT 1 FROM lead_activities a WHERE a.lead_id = NEW.lead_id
                   AND a.metadata->>'messageId' = regexp_replace(NEW.metadata->>'messageId', '^.*:', ''))
     ) THEN
    RETURN NULL; -- quem enviou ja registrou a mensagem
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS a_f5_skip_agent_echo ON public.lead_activities;
CREATE TRIGGER a_f5_skip_agent_echo BEFORE INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_skip_agent_echo();

-- apaga as copias ja gravadas, somente quando o registro do agente existe no mesmo lead
DELETE FROM public.lead_activities e
 WHERE e.author_id IS NULL
   AND e.metadata->>'track_source' = 'f5_system'
   AND starts_with(COALESCE(e.metadata->>'track_id', ''), 'agent_')
   AND EXISTS (SELECT 1 FROM public.lead_activities a
                WHERE a.lead_id = e.lead_id AND a.id <> e.id AND a.metadata->>'via' = 'ai_agent'
                  AND a.metadata->>'messageId' = regexp_replace(e.metadata->>'messageId', '^.*:', ''));

COMMIT;
