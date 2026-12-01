-- SEGURANÇA: códigos de redefinição de senha estavam legíveis e alteráveis SEM LOGIN (policy USING true para anon).
-- Agora: o app só consegue GRAVAR um código novo; conferir e marcar como usado é feito por função no banco,
-- que responde apenas sim/não (nunca devolve códigos). Idempotente.

DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'password_reset_codes' LOOP
    EXECUTE format('DROP POLICY %I ON public.password_reset_codes', p.policyname);
  END LOOP;
END $$;

ALTER TABLE public.password_reset_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.password_reset_codes FROM anon, authenticated;
GRANT INSERT ON public.password_reset_codes TO anon, authenticated;

-- só cria código novo, não usado, com validade curta
CREATE POLICY password_reset_codes_insert_only ON public.password_reset_codes FOR INSERT TO anon, authenticated
  WITH CHECK (COALESCE(used, false) = false AND expires_at <= now() + interval '30 minutes');

-- Confere o código e já o marca como usado. Devolve só true/false.
CREATE OR REPLACE FUNCTION public.f5_consume_reset_code(p_email text, p_code text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF p_email IS NULL OR p_code IS NULL OR length(p_code) < 6 THEN RETURN false; END IF;
  SELECT id INTO v_id FROM public.password_reset_codes
   WHERE lower(email) = lower(btrim(p_email)) AND code = btrim(p_code) AND COALESCE(used, false) = false AND expires_at > now()
   ORDER BY expires_at DESC LIMIT 1;
  IF v_id IS NULL THEN RETURN false; END IF;
  UPDATE public.password_reset_codes SET used = true WHERE id = v_id;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.f5_consume_reset_code(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f5_consume_reset_code(text, text) TO anon, authenticated;

-- Marca como usados os códigos de um e-mail (fim do fluxo), sem revelar nada
CREATE OR REPLACE FUNCTION public.f5_burn_reset_codes(p_email text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.password_reset_codes SET used = true WHERE lower(email) = lower(btrim(p_email)) AND COALESCE(used, false) = false;
$$;
REVOKE ALL ON FUNCTION public.f5_burn_reset_codes(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f5_burn_reset_codes(text) TO anon, authenticated;

-- limpeza: códigos vencidos
DELETE FROM public.password_reset_codes WHERE expires_at < now() - interval '1 day';
