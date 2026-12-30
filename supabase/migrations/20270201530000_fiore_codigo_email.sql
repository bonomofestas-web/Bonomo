-- ==============================================================================
-- F5 SYSTEM • FIORE: CONFIRMACAO DE IDENTIDADE POR CODIGO NO E-MAIL
--  - Codigo de 6 numeros, 10 minutos, 5 tentativas; no maximo 1 envio por minuto e 5 por hora.
--  - So o servidor le e grava (sem policy). O codigo nunca fica em texto puro. Isolado por master_id.
-- Idempotente.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.fiore_identity_codes (
  contact_id uuid PRIMARY KEY REFERENCES public.fiore_contacts(id) ON DELETE CASCADE,
  master_id uuid NOT NULL,
  code_hash text,
  expires_at timestamptz,
  attempts int NOT NULL DEFAULT 0,
  sends int NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.fiore_identity_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiore_identity_codes FROM anon, authenticated;

-- Grava um codigo novo (cancela o anterior). Devolve 'ok', 'aguarde' ou 'limite'.
CREATE OR REPLACE FUNCTION public.f5_fiore_code_issue(p_contact uuid, p_master uuid, p_hash text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.fiore_identity_codes%ROWTYPE; v_fresh boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM fiore_contacts WHERE id = p_contact AND master_id = p_master AND active) THEN
    RAISE EXCEPTION 'Contato invalido.';
  END IF;
  INSERT INTO fiore_identity_codes (contact_id, master_id, sent_at) VALUES (p_contact, p_master, now() - interval '1 day')
    ON CONFLICT (contact_id) DO NOTHING;
  SELECT * INTO r FROM fiore_identity_codes WHERE contact_id = p_contact AND master_id = p_master FOR UPDATE;
  IF r.sent_at > now() - interval '1 minute' THEN RETURN 'aguarde'; END IF;
  v_fresh := r.window_start <= now() - interval '1 hour';
  IF NOT v_fresh AND r.sends >= 5 THEN RETURN 'limite'; END IF;
  UPDATE fiore_identity_codes
     SET code_hash = p_hash, expires_at = now() + interval '10 minutes', attempts = 0, sent_at = now(),
         sends = CASE WHEN v_fresh THEN 1 ELSE sends + 1 END, window_start = CASE WHEN v_fresh THEN now() ELSE window_start END
   WHERE contact_id = p_contact;
  RETURN 'ok';
END $$;

-- Confere o codigo. Devolve 'ok', 'errado', 'vencido' ou 'bloqueado'; certo, confirma a identidade pelo prazo.
CREATE OR REPLACE FUNCTION public.f5_fiore_code_check(p_contact uuid, p_master uuid, p_hash text, p_days int) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.fiore_identity_codes%ROWTYPE;
BEGIN
  SELECT * INTO r FROM fiore_identity_codes WHERE contact_id = p_contact AND master_id = p_master FOR UPDATE;
  IF NOT FOUND OR r.code_hash IS NULL OR r.expires_at <= now() THEN RETURN 'vencido'; END IF;
  IF r.attempts >= 5 THEN RETURN 'bloqueado'; END IF;
  IF r.code_hash IS DISTINCT FROM p_hash THEN
    UPDATE fiore_identity_codes SET attempts = attempts + 1 WHERE contact_id = p_contact;
    RETURN CASE WHEN r.attempts >= 4 THEN 'bloqueado' ELSE 'errado' END;
  END IF;
  UPDATE fiore_identity_codes SET code_hash = NULL, expires_at = NULL WHERE contact_id = p_contact;
  UPDATE fiore_contacts SET verified_until = now() + make_interval(days => p_days), verified_by = COALESCE(collaborator_id, master_id)
   WHERE id = p_contact AND master_id = p_master AND active;
  RETURN 'ok';
END $$;

REVOKE ALL ON FUNCTION public.f5_fiore_code_issue(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.f5_fiore_code_check(uuid, uuid, text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_fiore_code_issue(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.f5_fiore_code_check(uuid, uuid, text, int) TO service_role;
NOTIFY pgrst, 'reload schema';
