-- Projetos: anexos sem Google Drive vão para o armazenamento do F5.
-- R2 é o principal; o Supabase Storage (bucket privado ot-files) é a reserva quando o R2 passa do teto ou falha.
-- O provedor fica gravado em cada anexo, então arquivos antigos continuam abrindo se a unidade conectar o Drive.

-- 1) Provedor 'r2' passa a ser aceito
ALTER TABLE public.ot_attachments DROP CONSTRAINT IF EXISTS ot_attachments_provider_check;
ALTER TABLE public.ot_attachments
  ADD CONSTRAINT ot_attachments_provider_check CHECK (provider IN ('supabase', 'google-drive', 'r2'));

-- 2) Bucket privado da reserva (sem policy: só o servidor, com a chave de serviço, lê e grava)
INSERT INTO storage.buckets (id, name, public)
VALUES ('ot-files', 'ot-files', false)
ON CONFLICT (id) DO NOTHING;

-- 3) Quanto Projetos ocupa no R2 (o servidor compara com PROJETOS_R2_MAX_GB). Só a chave de serviço chama.
CREATE OR REPLACE FUNCTION public.ot_r2_usage_bytes() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(SUM(size), 0)::bigint FROM public.ot_attachments WHERE provider = 'r2'
$$;
REVOKE ALL ON FUNCTION public.ot_r2_usage_bytes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ot_r2_usage_bytes() TO service_role;
