-- O relógio do banco (pg_cron) chama /api/mcp?action=tick com o segredo guardado no cofre (vault 'cron_secret').
-- Se o CRON_SECRET da Vercel for outro, o servidor responde 404 e NENHUM tick roda (fila dos agentes, Standby, avisos do Fiore).
-- Esta função deixa o servidor conferir o segredo direto no cofre, sem expor o valor. Só o service role executa.
CREATE OR REPLACE FUNCTION public.f5_cron_secret_ok(p_secret TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, vault AS $$
  SELECT p_secret IS NOT NULL AND length(p_secret) >= 16
    AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret' AND decrypted_secret = p_secret);
$$;
REVOKE ALL ON FUNCTION public.f5_cron_secret_ok(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_cron_secret_ok(TEXT) TO service_role;
