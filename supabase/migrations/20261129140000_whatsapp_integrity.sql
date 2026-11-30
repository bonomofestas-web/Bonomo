-- ==============================================================================
-- F5 SYSTEM • INTEGRIDADE DO WHATSAPP (Supabase Pro)
-- Data: 2026-11-29
--
-- 1) Índices para a deduplicação do webhook (busca por metadata->>messageId era full scan).
-- 2) Trava única (origem, messageId): a mesma mensagem da mesma instância existe UMA vez no sistema
--    (o índice antigo era por lead e deixava a mesma mensagem cair em dois leads).
-- 3) lead_activities.master_id preenchido por trigger: permite Realtime filtrado por Master.
-- 4) leads.phone_key (mesma regra de public.phone_match_key) + índice por funil: casamento exato de telefone.
--
-- Idempotente. Não apaga dados. Se existirem duplicados, a trava única NÃO é criada e um NOTICE informa.
-- ==============================================================================

-- 1. Índices de deduplicação ---------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_lead_activities_meta_message_id
  ON public.lead_activities ((metadata->>'messageId'))
  WHERE metadata->>'messageId' IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lead_activities_meta_message_id_snake
  ON public.lead_activities ((metadata->>'message_id'))
  WHERE metadata->>'message_id' IS NOT NULL;

-- 2. Trava única por (origem, messageId) --------------------------------------
DO $$
DECLARE
  dup_count INT;
BEGIN
  SELECT count(*) INTO dup_count FROM (
    SELECT 1
    FROM public.lead_activities
    WHERE metadata->>'messageId' IS NOT NULL
      AND metadata->>'senderSourceId' IS NOT NULL
    GROUP BY metadata->>'senderSourceId', metadata->>'messageId'
    HAVING count(*) > 1
  ) d;

  IF dup_count > 0 THEN
    RAISE NOTICE 'idx_lead_activities_unique_source_msg NAO criado: % grupo(s) de mensagens duplicadas (mesma origem + messageId). Limpe e rode de novo.', dup_count;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_activities_unique_source_msg
      ON public.lead_activities ((metadata->>'senderSourceId'), (metadata->>'messageId'))
      WHERE metadata->>'messageId' IS NOT NULL AND metadata->>'senderSourceId' IS NOT NULL;
  END IF;
END $$;

-- 3. master_id em lead_activities ----------------------------------------------
ALTER TABLE public.lead_activities ADD COLUMN IF NOT EXISTS master_id UUID;

CREATE OR REPLACE FUNCTION public.lead_activities_fill_master_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.master_id IS NULL AND NEW.lead_id IS NOT NULL THEN
    SELECT l.master_id INTO NEW.master_id FROM public.leads l WHERE l.id = NEW.lead_id;
    IF NEW.master_id IS NULL THEN
      SELECT c.master_id INTO NEW.master_id FROM public.clients c WHERE c.id::text = NEW.lead_id::text;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lead_activities_fill_master_id ON public.lead_activities;
CREATE TRIGGER trg_lead_activities_fill_master_id
  BEFORE INSERT OR UPDATE OF lead_id ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.lead_activities_fill_master_id();

UPDATE public.lead_activities a
SET master_id = l.master_id
FROM public.leads l
WHERE a.master_id IS NULL AND a.lead_id = l.id AND l.master_id IS NOT NULL;

UPDATE public.lead_activities a
SET master_id = c.master_id
FROM public.clients c
WHERE a.master_id IS NULL AND a.lead_id::text = c.id::text AND c.master_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lead_activities_master_id ON public.lead_activities (master_id);

-- 4. leads.phone_key -------------------------------------------------------------
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS phone_key TEXT GENERATED ALWAYS AS (public.phone_match_key(phone)) STORED;

CREATE INDEX IF NOT EXISTS idx_leads_funnel_phone_key
  ON public.leads (funnel_id, phone_key)
  WHERE phone_key IS NOT NULL;
