-- Histórico de logins por QR Code que a própria pessoa autorizou (a tabela continua sem acesso direto). Idempotente.
CREATE OR REPLACE FUNCTION public.qr_login_history() RETURNS TABLE (approved_at timestamptz, agent text, entered boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.approved_at, left(COALESCE(s.req_agent, ''), 160), s.status = 'claimed'
    FROM public.login_qr_sessions s
   WHERE auth.uid() IS NOT NULL AND s.approved_user = auth.uid() AND s.approved_at IS NOT NULL
   ORDER BY s.approved_at DESC
   LIMIT 20;
$$;
REVOKE ALL ON FUNCTION public.qr_login_history() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.qr_login_history() TO authenticated;
NOTIFY pgrst, 'reload schema';
