-- Contato do lead. Idempotente.
-- 1) Lead que ficou sem contato ganha na próxima mensagem (o gatilho passa a rodar também em last_message_at).
DROP TRIGGER IF EXISTS f5_leads_zzz_contacts ON public.leads;
CREATE TRIGGER f5_leads_zzz_contacts BEFORE INSERT OR UPDATE OF phone, contacts, venue_id, contact_id, last_message_at ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_lead_contacts();

-- 2) O nome em código (LEAD-XXXXXX) nunca sobrescreve o nome do contato.
CREATE OR REPLACE FUNCTION public.sync_lead_contact_info()
RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
  IF NEW.contact_id IS NOT NULL THEN
    UPDATE public.contacts
       SET name = COALESCE(CASE WHEN TRIM(NEW.name) LIKE 'LEAD-%' THEN NULL ELSE NULLIF(TRIM(NEW.name), '') END, name),
           primary_phone = COALESCE(NULLIF(TRIM(NEW.phone), ''), primary_phone),
           email = COALESCE(NULLIF(TRIM(NEW.email), ''), email),
           updated_at = timezone('utc'::text, now())
     WHERE id = NEW.contact_id AND master_id = NEW.master_id;
  END IF;
  RETURN NEW;
END;
$function$;
