-- Tipo de cada mensagem do WhatsApp em coluna própria (lead_activities.message_type).
-- Daqui para frente o webhook grava o tipo que vem da marcação do WhatsApp (messageType).
-- Histórico: varredura estima o tipo pelo texto/título/arquivo e marca message_type_estimated = true.
-- Idempotente. Não muda master_id nem nenhuma outra coluna.

ALTER TABLE public.lead_activities ADD COLUMN IF NOT EXISTS message_type text;
ALTER TABLE public.lead_activities ADD COLUMN IF NOT EXISTS message_type_estimated boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_activities_message_type_check') THEN
    ALTER TABLE public.lead_activities ADD CONSTRAINT lead_activities_message_type_check CHECK (
      message_type IS NULL OR message_type IN (
        'text', 'image', 'video', 'gif', 'audio', 'voice', 'document', 'sticker', 'contact',
        'location', 'reaction', 'poll', 'edit', 'revoke', 'button_reply', 'unknown'
      )
    );
  END IF;
END $$;

-- Estimativa a partir do que ficou gravado: "[media:url|tipo] legenda", título e extensão do arquivo.
CREATE OR REPLACE FUNCTION public.f5_guess_message_type(p_text text, p_title text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  WITH x AS (
    SELECT
      coalesce(p_text, '') AS t,
      lower(coalesce(p_title, '')) AS ti,
      lower(substring(coalesce(p_text, '') FROM '^\[media:[^|\]]*\|([a-z]+)\]')) AS tag,
      lower(substring(coalesce(p_text, '') FROM '^\[media:([^|\]]*)')) AS url,
      lower(btrim(regexp_replace(coalesce(p_text, ''), '^\[media:[^\]]*\]\s*', ''))) AS cap
  )
  SELECT CASE
    WHEN tag = 'sticker' OR ti LIKE '%figurinha%' OR cap IN ('figurinha', '✨ figurinha') THEN 'sticker'
    WHEN tag IN ('vcard', 'contact') OR ti LIKE 'contato %' OR ti = 'contato compartilhado' OR cap LIKE 'contato:%' OR t LIKE 'BEGIN:VCARD%' THEN 'contact'
    -- WhatsApp converte foto em JPEG: .webp sem legenda é figurinha
    WHEN tag = 'image' AND url ~ '\.webp(\?.*)?$' AND (cap = '' OR cap IN ('foto', '📷 foto')) THEN 'sticker'
    WHEN tag IN ('image', 'video') AND cap = 'gif' THEN 'gif'
    WHEN tag = 'image' THEN 'image'
    WHEN tag = 'video' THEN 'video'
    WHEN tag = 'audio' AND (ti LIKE '%voz%' OR cap LIKE '%mensagem de voz%' OR url ~ '\.(ogg|opus)(\?.*)?$') THEN 'voice'
    WHEN tag = 'audio' THEN 'audio'
    WHEN tag = 'document' THEN 'document'
    WHEN tag IS NULL AND url IS NULL AND (ti LIKE '%voz%' OR cap LIKE 'mensagem de voz%' OR cap LIKE '🎵%') THEN 'voice'
    WHEN cap IN ('foto', '📷 foto') OR ti LIKE 'foto %' THEN 'image'
    WHEN cap IN ('vídeo', 'video', '🎥 vídeo', '🎬 vídeo') THEN 'video'
    WHEN cap IN ('gif', '🎬 gif') THEN 'gif'
    WHEN cap IN ('documento', '📄 documento') OR cap LIKE 'documento:%' OR cap LIKE '📄 documento:%' THEN 'document'
    WHEN ti LIKE 'vídeo %' OR ti LIKE 'video %' THEN 'video'
    WHEN ti LIKE 'documento %' THEN 'document'
    WHEN url IS NOT NULL AND url ~ '\.(jpe?g|png|gif|heic)(\?.*)?$' THEN 'image'
    WHEN url IS NOT NULL AND url ~ '\.(mp4|mov|webm|mkv)(\?.*)?$' THEN 'video'
    WHEN url IS NOT NULL AND url ~ '\.(ogg|opus|mp3|m4a|aac|wav)(\?.*)?$' THEN 'voice'
    WHEN url IS NOT NULL THEN 'document'
    ELSE 'text'
  END
  FROM x;
$$;

-- Mensagem gravada sem tipo (composer do sistema, caminhos antigos): estima na entrada.
-- O tipo vindo do webhook (message_type preenchido) nunca é sobrescrito.
CREATE OR REPLACE FUNCTION public.f5_lead_activity_message_type()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.type = 'contact' AND NEW.message_type IS NULL THEN
    NEW.message_type := public.f5_guess_message_type(NEW.text, NEW.title);
    -- tipo explícito na marcação [media:url|tipo] gravada pelo próprio sistema não é estimativa
    NEW.message_type_estimated := coalesce(NEW.text, '') !~ '^\[media:[^|\]]*\|(image|video|audio|document|sticker|vcard)\]';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lead_activity_message_type ON public.lead_activities;
CREATE TRIGGER trg_lead_activity_message_type
  BEFORE INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_lead_activity_message_type();

-- Varredura do histórico (só mensagens do WhatsApp sem tipo): estimado.
UPDATE public.lead_activities
SET message_type = public.f5_guess_message_type(text, title),
    message_type_estimated = true
-- Re-executável: só mexe no que é estimativa (o que veio do webhook fica como está).
WHERE type = 'contact' AND (message_type IS NULL OR message_type_estimated);
