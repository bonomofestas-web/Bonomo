-- Fornecedor e colaborador deixam de ser "contato" também no código: FORN-XXXXXXXX e COLAB-XXXXXXXX.
-- O sufixo se mantém (não quebra a unicidade por Master); voltar a ser contato comum volta o prefixo CONT-.
-- Idempotente.

CREATE OR REPLACE FUNCTION public.f5_contact_code_by_role()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_prefix text := CASE WHEN COALESCE(NEW.is_collaborator, false) THEN 'COLAB'
                        WHEN COALESCE(NEW.is_supplier, false) THEN 'FORN'
                        ELSE 'CONT' END;
  v_suffix text := substring(COALESCE(NEW.code, '') FROM '^(?:CONT|FORN|COLAB)-(.+)$');
  v_new text;
BEGIN
  IF v_suffix IS NULL THEN RETURN NEW; END IF;
  v_new := v_prefix || '-' || v_suffix;
  IF v_new IS DISTINCT FROM NEW.code
     AND NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.master_id = NEW.master_id AND c.code = v_new AND c.id IS DISTINCT FROM NEW.id) THEN
    NEW.code := v_new;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS f5_contact_code_by_role ON public.contacts;
CREATE TRIGGER f5_contact_code_by_role
BEFORE INSERT OR UPDATE OF is_supplier, is_collaborator ON public.contacts
FOR EACH ROW EXECUTE FUNCTION public.f5_contact_code_by_role();

-- Quem já é fornecedor ou colaborador ganha o código novo
UPDATE public.contacts SET is_supplier = is_supplier WHERE COALESCE(is_supplier, false) OR COALESCE(is_collaborator, false);
