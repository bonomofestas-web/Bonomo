-- Troca os links do Cloudflare R2 pelos do Supabase Storage (bucket media) em TODAS as colunas de texto/json do schema public.
-- PRODUCAO (isclgcnxzkzdztrwfxng). Rodar no SQL Editor do Supabase DEPOIS que scripts/r2-to-supabase.mts copiou os arquivos.
-- Idempotente: so toca linhas que ainda tem o link antigo. Mesma chave do arquivo; so muda o endereco.
DO $$
DECLARE
  r record;
  old_url text := 'https://pub-dfdef15994014f9c933c40b4ccde124b.r2.dev/';
  new_url text := 'https://isclgcnxzkzdztrwfxng.supabase.co/storage/v1/object/public/media/';
  old_enc text := 'https%3A%2F%2Fpub-dfdef15994014f9c933c40b4ccde124b.r2.dev%2F';
  new_enc text := 'https%3A%2F%2Fisclgcnxzkzdztrwfxng.supabase.co%2Fstorage%2Fv1%2Fobject%2Fpublic%2Fmedia%2F';
  n bigint;
BEGIN
  FOR r IN
    SELECT c.relname AS tbl, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS typ
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid AND c.relkind IN ('r', 'p')
      JOIN pg_namespace ns ON ns.oid = c.relnamespace AND ns.nspname = 'public'
     WHERE a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
       AND format_type(a.atttypid, a.atttypmod) ~ '^(text|character varying.*|jsonb|json|text\[\]|character varying.*\[\])$'
  LOOP
    EXECUTE format(
      'UPDATE public.%I SET %I = replace(replace(%I::text, %L, %L), %L, %L)::%s WHERE %I::text LIKE %L OR %I::text LIKE %L',
      r.tbl, r.col, r.col, old_url, new_url, old_enc, new_enc, r.typ,
      r.col, '%' || old_url || '%', r.col, '%' || old_enc || '%');
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN RAISE NOTICE '%.%: % linhas', r.tbl, r.col, n; END IF;
  END LOOP;
END $$;
