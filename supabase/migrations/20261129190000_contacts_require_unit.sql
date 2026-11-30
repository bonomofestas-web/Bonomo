-- ==============================================================================
-- F5 SYSTEM • TODO CONTATO PERTENCE A UMA UNIDADE
-- Data: 2026-11-29 • Rodar DEPOIS de 20261129180000_venue_sharing.sql
--
-- Contato sem unidade não deveria existir: ninguém além do Master o enxerga e ele fura o isolamento entre unidades.
-- 1) Contato sem unidade que herda unidade de um familiar ganha a base dele.
-- 2) Contato sem unidade e SEM NENHUM vínculo (lead, contrato, proposta, agenda, financeiro, família, indicação,
--    pesquisa, fornecedor) é apagado.
-- 3) Trava: contato ativo precisa de base (CHECK). Trigger completa a base pela unidade de origem (owner_venue_id).
-- Contatos sem unidade que ainda tenham vínculo (não deveria haver) ficam e a trava valida só registros novos:
-- um NOTICE informa quantos sobraram para revisão manual.
--
-- Idempotente.
-- ==============================================================================

-- 1. Herda a base de um familiar (pai/filho na contact_dependents) que já tenha base
UPDATE public.contacts c
SET contact_base_id = rel.contact_base_id, owner_venue_id = rel.owner_venue_id
FROM (
  SELECT DISTINCT ON (x.cid) x.cid, o.contact_base_id, o.owner_venue_id
  FROM (
    SELECT d.dependent_contact_id AS cid, d.parent_contact_id AS other FROM public.contact_dependents d
    UNION ALL
    SELECT d.parent_contact_id, d.dependent_contact_id FROM public.contact_dependents d
  ) x
  JOIN public.contacts o ON o.id = x.other AND o.contact_base_id IS NOT NULL AND o.deleted_at IS NULL
  ORDER BY x.cid, o.created_at
) rel
WHERE c.id = rel.cid AND c.contact_base_id IS NULL AND c.deleted_at IS NULL;

-- 2. Apaga contatos sem unidade e sem nenhum vínculo
DO $$
DECLARE
  v_deleted INT;
BEGIN
  DELETE FROM public.contacts c
  WHERE c.deleted_at IS NULL
    AND c.contact_base_id IS NULL
    AND COALESCE(c.is_supplier, false) = false
    AND COALESCE(c.is_collaborator, false) = false
    AND NOT EXISTS (SELECT 1 FROM public.leads x WHERE x.contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.contracts x WHERE x.contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.proposals x WHERE x.contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.event_schedules x WHERE x.contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.fin_receivables x WHERE x.contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.fin_payables x WHERE x.supplier_contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.supplier_quotes x WHERE x.contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.clients x WHERE x.migrated_to_contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.contact_dependents x WHERE x.parent_contact_id = c.id OR x.dependent_contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.referrals x WHERE x.contact_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.survey_responses x WHERE x.contact_id = c.id);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RAISE NOTICE 'Contatos sem unidade apagados: %', v_deleted;
END $$;

-- 3. Trigger: completa a base pela unidade de origem
CREATE OR REPLACE FUNCTION public.trg_contacts_fill_base()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.contact_base_id IS NULL AND NEW.owner_venue_id IS NOT NULL THEN
    SELECT m.group_id INTO NEW.contact_base_id
    FROM public.venue_share_membership m
    WHERE m.venue_id = NEW.owner_venue_id AND m.resource = 'contacts';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contacts_fill_base ON public.contacts;
CREATE TRIGGER trg_contacts_fill_base
  BEFORE INSERT OR UPDATE OF contact_base_id, owner_venue_id ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.trg_contacts_fill_base();

-- 4. Trava: contato ativo sem base é recusado
DO $$
DECLARE
  v_left INT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contacts_unit_required' AND conrelid = 'public.contacts'::regclass) THEN
    ALTER TABLE public.contacts
      ADD CONSTRAINT contacts_unit_required CHECK (deleted_at IS NOT NULL OR contact_base_id IS NOT NULL) NOT VALID;
  END IF;
  SELECT count(*) INTO v_left FROM public.contacts WHERE deleted_at IS NULL AND contact_base_id IS NULL;
  IF v_left = 0 THEN
    ALTER TABLE public.contacts VALIDATE CONSTRAINT contacts_unit_required;
  ELSE
    RAISE NOTICE 'Ainda há % contato(s) sem unidade COM vínculos: a trava vale para novos registros; revise-os manualmente.', v_left;
  END IF;
END $$;

-- 5. A divisão não pode mais "soltar" um contato sem unidade: sem uso, ele fica onde está
CREATE OR REPLACE FUNCTION public.split_contact_by_base(p_contact_id UUID, p_keep_base UUID DEFAULT NULL)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.contacts%ROWTYPE;
  v_owner_base UUID;
  v_owner_venue UUID;
  b RECORD;
  v_new UUID;
  v_copies INT := 0;
BEGIN
  SELECT * INTO c FROM public.contacts WHERE id = p_contact_id;
  IF NOT FOUND THEN RETURN 0; END IF;

  IF to_regclass('pg_temp._cuses') IS NULL THEN
    CREATE TEMP TABLE _cuses (venue_id UUID, first_use TIMESTAMPTZ, base_id UUID) ON COMMIT DROP;
  END IF;
  DELETE FROM _cuses;
  INSERT INTO _cuses
    SELECT u.venue_id, u.first_use, m.group_id
    FROM public.contact_venue_uses(p_contact_id) u
    JOIN public.venue_share_membership m ON m.venue_id = u.venue_id AND m.resource = 'contacts';

  IF NOT EXISTS (SELECT 1 FROM _cuses) THEN
    RETURN 0;
  END IF;

  IF p_keep_base IS NOT NULL AND EXISTS (SELECT 1 FROM _cuses WHERE base_id = p_keep_base) THEN
    v_owner_base := p_keep_base;
  ELSE
    SELECT base_id INTO v_owner_base FROM _cuses ORDER BY first_use ASC NULLS LAST, venue_id LIMIT 1;
  END IF;
  SELECT venue_id INTO v_owner_venue FROM _cuses WHERE base_id = v_owner_base ORDER BY first_use ASC NULLS LAST, venue_id LIMIT 1;

  UPDATE public.contacts SET contact_base_id = v_owner_base, owner_venue_id = v_owner_venue WHERE id = p_contact_id;

  FOR b IN
    SELECT base_id, array_agg(venue_id ORDER BY first_use NULLS LAST) AS venues
    FROM _cuses WHERE base_id <> v_owner_base GROUP BY base_id
  LOOP
    SELECT id INTO v_new FROM public.contacts
     WHERE master_id = c.master_id AND contact_base_id = b.base_id AND deleted_at IS NULL
       AND c.primary_phone_key IS NOT NULL AND primary_phone_key = c.primary_phone_key
     LIMIT 1;
    IF v_new IS NULL THEN
      v_new := gen_random_uuid();
      INSERT INTO public.contacts (
        id, master_id, code, name, primary_phone, secondary_phone,
        is_supplier, supplier_profile, is_collaborator, collaborator_id,
        contact_base_id, owner_venue_id, created_at, updated_at
      ) VALUES (
        v_new, c.master_id, public.new_contact_code(), c.name, c.primary_phone, c.secondary_phone,
        COALESCE(c.is_supplier, false), c.supplier_profile, COALESCE(c.is_collaborator, false), c.collaborator_id,
        b.base_id, b.venues[1], now(), now()
      );
      v_copies := v_copies + 1;
    END IF;
    PERFORM public.repoint_contact_refs(p_contact_id, v_new, b.venues);
    v_new := NULL;
  END LOOP;

  RETURN v_copies;
END;
$$;
REVOKE ALL ON FUNCTION public.split_contact_by_base(UUID, UUID) FROM anon, authenticated, public;
