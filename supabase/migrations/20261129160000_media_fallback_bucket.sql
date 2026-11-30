-- ==============================================================================
-- F5 SYSTEM • RESERVA DE MÍDIA NO SUPABASE STORAGE (bucket media-fallback)
-- Data: 2026-11-29
--
-- O Cloudflare R2 continua sendo o armazenamento principal (egress grátis). Quando o R2 falha
-- (fora do ar, credencial errada, cota cheia), o app e o webhook gravam no bucket media-fallback.
-- - Leitura pública (igual às URLs públicas do R2), limite de 100 MB por arquivo.
-- - Escrita pelo navegador só para usuários autenticados e só neste bucket; sem update/delete pelo cliente.
-- - O webhook usa service role (não depende de policy).
--
-- Idempotente.
-- ==============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('media-fallback', 'media-fallback', true, 104857600)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'media_fallback_authenticated_insert'
  ) THEN
    CREATE POLICY media_fallback_authenticated_insert
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (bucket_id = 'media-fallback');
  END IF;
END $$;
