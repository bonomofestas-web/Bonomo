-- Midias do Fiore: tudo que a pessoa manda (audio, imagem, video, arquivo) e tudo que o Fiore envia fica guardado no
-- Supabase Storage (bucket media, pasta whatsapp/fiore_<numero>/AAAA-MM) e registrado aqui, com link para ouvir/ver.
-- Temporario: expires_at (padrao 30 dias) e o servidor apaga arquivo e linha depois disso.
-- RLS ligada e sem policy: so o servidor (service role) le e grava. master_id fica nulo ate a pessoa escolher a conta.
CREATE TABLE IF NOT EXISTS public.fiore_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID REFERENCES public.collaborators(id) ON DELETE CASCADE,
  instance_id UUID REFERENCES public.fiore_instances(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  kind TEXT NOT NULL,
  mime TEXT,
  file_name TEXT,
  size_bytes BIGINT,
  storage_key TEXT,
  url TEXT,
  caption TEXT,
  transcription TEXT,
  message_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days')
);
CREATE INDEX IF NOT EXISTS idx_fiore_media_phone ON public.fiore_media (phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fiore_media_master ON public.fiore_media (master_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fiore_media_expires ON public.fiore_media (expires_at);
ALTER TABLE public.fiore_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_media FROM anon, authenticated;
GRANT ALL ON public.fiore_media TO service_role;
