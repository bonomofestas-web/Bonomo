-- ==============================================================================
-- F5 SYSTEM • COMPARTILHAMENTO ENTRE UNIDADES CONTROLADO PELO MASTER
-- Data: 2026-11-29
--
-- Cada unidade é independente por padrão. O Master libera o compartilhamento entre unidades do MESMO Master,
-- por tipo de dado, respeitando dependências:
--   contacts (Contatos)            → base de contatos/leads compartilhada
--   clients  (Clientes)            → depende de contacts
--   suppliers (Fornecedores)       → depende de contacts
--   contracts (Contratos)          → depende de clients
--   connections (WhatsApp/Facebook e demais conexões) → depende de contacts
--
-- Modelo: para cada recurso, as unidades são agrupadas (venue_share_groups); unidades no mesmo grupo compartilham.
-- Contatos: contacts.contact_base_id = grupo do recurso `contacts`; a unicidade de telefone/CPF passa a ser por base.
-- Contato usado por unidades de bases diferentes é dividido: a unidade dona (uso mais antigo) fica com a ficha
-- completa; as demais recebem cópia só com nome e telefone, e as referências de cada unidade apontam para a cópia dela.
--
-- Nunca compartilha entre Masters (master_id é checado em todas as funções).
-- Idempotente.
-- ==============================================================================

-- 1. Tabelas -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venue_share_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  resource TEXT NOT NULL CHECK (resource IN ('contacts', 'clients', 'suppliers', 'contracts', 'connections')),
  name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_venue_share_groups_master ON public.venue_share_groups (master_id, resource);

CREATE TABLE IF NOT EXISTS public.venue_share_membership (
  master_id UUID NOT NULL,
  venue_id UUID NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  resource TEXT NOT NULL CHECK (resource IN ('contacts', 'clients', 'suppliers', 'contracts', 'connections')),
  group_id UUID NOT NULL REFERENCES public.venue_share_groups(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (venue_id, resource)
);
CREATE INDEX IF NOT EXISTS idx_venue_share_membership_group ON public.venue_share_membership (group_id);
CREATE INDEX IF NOT EXISTS idx_venue_share_membership_master ON public.venue_share_membership (master_id, resource);

CREATE TABLE IF NOT EXISTS public.venue_share_changes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  resource TEXT NOT NULL,
  venue_id UUID NOT NULL,
  from_group_id UUID,
  to_group_id UUID,
  action TEXT NOT NULL,
  affected_count INT NOT NULL DEFAULT 0,
  details JSONB,
  changed_by UUID,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_venue_share_changes_master ON public.venue_share_changes (master_id, changed_at DESC);

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS contact_base_id UUID;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS owner_venue_id UUID;
CREATE INDEX IF NOT EXISTS idx_contacts_base ON public.contacts (master_id, contact_base_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_owner_venue ON public.contacts (owner_venue_id) WHERE deleted_at IS NULL;

-- 2. Funções auxiliares -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.share_resource_deps(p_resource TEXT)
RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_resource
    WHEN 'clients' THEN ARRAY['contacts']
    WHEN 'suppliers' THEN ARRAY['contacts']
    WHEN 'contracts' THEN ARRAY['clients']
    WHEN 'connections' THEN ARRAY['contacts']
    ELSE ARRAY[]::TEXT[]
  END
$$;

-- Unidades que compartilham o recurso com a unidade informada (inclui ela mesma)
CREATE OR REPLACE FUNCTION public.venues_sharing_with(p_venue_id UUID, p_resource TEXT)
RETURNS SETOF UUID LANGUAGE sql STABLE AS $$
  SELECT m2.venue_id
  FROM public.venue_share_membership m1
  JOIN public.venue_share_membership m2 ON m2.group_id = m1.group_id AND m2.resource = m1.resource
  WHERE m1.venue_id = p_venue_id AND m1.resource = p_resource
  UNION
  SELECT p_venue_id
$$;

-- Masters do usuário logado (master pelo id, colaborador pelo id ou e-mail)
CREATE OR REPLACE FUNCTION public.current_user_master_ids()
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(c.master_id, c.id)
  FROM public.collaborators c
  WHERE c.id = auth.uid()
     OR (auth.jwt() ->> 'email' IS NOT NULL AND lower(c.email) = lower(auth.jwt() ->> 'email'))
  UNION
  SELECT v.master_id FROM public.venues v WHERE v.master_id = auth.uid()
$$;

-- Usuário logado pode alterar compartilhamento deste Master? (o próprio Master, colaborador role master, ou dev)
CREATE OR REPLACE FUNCTION public.can_manage_venue_sharing(p_master_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() = p_master_id
      OR EXISTS (
        SELECT 1 FROM public.collaborators c
        WHERE (c.id = auth.uid() OR (auth.jwt() ->> 'email' IS NOT NULL AND lower(c.email) = lower(auth.jwt() ->> 'email')))
          AND (c.is_dev = true OR (c.role = 'master' AND (c.id = p_master_id OR c.master_id = p_master_id)))
      )
$$;

-- Consistência: unidades no mesmo grupo de um recurso precisam estar no mesmo grupo de cada dependência
CREATE OR REPLACE FUNCTION public.venue_sharing_violations(p_master_id UUID)
RETURNS TABLE (resource TEXT, dependency TEXT, group_id UUID)
LANGUAGE sql STABLE AS $$
  SELECT m.resource, d.dep, m.group_id
  FROM public.venue_share_membership m
  CROSS JOIN LATERAL unnest(public.share_resource_deps(m.resource)) AS d(dep)
  JOIN public.venue_share_membership md ON md.venue_id = m.venue_id AND md.resource = d.dep
  WHERE m.master_id = p_master_id
  GROUP BY m.resource, d.dep, m.group_id
  HAVING count(DISTINCT md.group_id) > 1
$$;

CREATE OR REPLACE FUNCTION public.trg_venue_share_membership_check()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_master UUID := COALESCE(NEW.master_id, OLD.master_id);
  v_bad RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM public.venues v WHERE v.id = COALESCE(NEW.venue_id, OLD.venue_id) AND v.master_id IS DISTINCT FROM v_master) THEN
    RAISE EXCEPTION 'Compartilhamento inválido: unidade de outro Master.';
  END IF;
  IF NEW.group_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.venue_share_groups g WHERE g.id = NEW.group_id AND (g.master_id <> v_master OR g.resource <> NEW.resource)) THEN
    RAISE EXCEPTION 'Compartilhamento inválido: grupo de outro Master ou de outro recurso.';
  END IF;
  SELECT * INTO v_bad FROM public.venue_sharing_violations(v_master) LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Compartilhamento inválido: % exige % compartilhado entre as mesmas unidades.', v_bad.resource, v_bad.dependency;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_venue_share_membership_check ON public.venue_share_membership;
CREATE CONSTRAINT TRIGGER trg_venue_share_membership_check
  AFTER INSERT OR UPDATE ON public.venue_share_membership
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.trg_venue_share_membership_check();

-- Grupos isolados para uma unidade (todos os recursos que ela ainda não tem)
CREATE OR REPLACE FUNCTION public.ensure_venue_share_groups(p_venue_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID;
  v_name TEXT;
  r TEXT;
  g UUID;
BEGIN
  SELECT master_id, name INTO v_master, v_name FROM public.venues WHERE id = p_venue_id;
  IF v_master IS NULL THEN RETURN; END IF;
  FOREACH r IN ARRAY ARRAY['contacts', 'clients', 'suppliers', 'contracts', 'connections'] LOOP
    IF NOT EXISTS (SELECT 1 FROM public.venue_share_membership WHERE venue_id = p_venue_id AND resource = r) THEN
      INSERT INTO public.venue_share_groups (master_id, resource, name) VALUES (v_master, r, v_name) RETURNING id INTO g;
      INSERT INTO public.venue_share_membership (master_id, venue_id, resource, group_id) VALUES (v_master, p_venue_id, r, g);
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_venues_share_groups()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.ensure_venue_share_groups(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_venues_share_groups ON public.venues;
CREATE TRIGGER trg_venues_share_groups
  AFTER INSERT OR UPDATE OF master_id ON public.venues
  FOR EACH ROW WHEN (NEW.master_id IS NOT NULL)
  EXECUTE FUNCTION public.trg_venues_share_groups();

-- 3. Uso do contato por unidade (com a data do uso mais antigo) --------------------------
CREATE OR REPLACE FUNCTION public.contact_venue_uses(p_contact_id UUID)
RETURNS TABLE (venue_id UUID, first_use TIMESTAMPTZ)
LANGUAGE sql STABLE AS $$
  SELECT u.vid, min(u.ts) FROM (
    SELECT a.venue_id vid, COALESCE(a.first_interaction_at, a.created_at) ts FROM public.contact_venue_access a WHERE a.contact_id = p_contact_id
    UNION ALL SELECT l.venue_id, l.created_at FROM public.leads l WHERE l.contact_id = p_contact_id AND l.venue_id IS NOT NULL
    UNION ALL SELECT k.venue_id, k.created_at FROM public.contracts k WHERE k.contact_id = p_contact_id AND k.venue_id IS NOT NULL
    UNION ALL SELECT p.venue_id, p.created_at FROM public.proposals p WHERE p.contact_id = p_contact_id AND p.venue_id IS NOT NULL
    UNION ALL SELECT e.venue_id, e.created_at FROM public.event_schedules e WHERE e.contact_id = p_contact_id AND e.venue_id IS NOT NULL
    UNION ALL SELECT r.venue_id, r.created_at FROM public.fin_receivables r WHERE r.contact_id = p_contact_id AND r.venue_id IS NOT NULL
    UNION ALL SELECT f.venue_id, f.created_at FROM public.fin_payables f WHERE f.supplier_contact_id = p_contact_id AND f.venue_id IS NOT NULL
    UNION ALL SELECT q.venue_id, q.created_at FROM public.supplier_quotes q WHERE q.contact_id = p_contact_id AND q.venue_id IS NOT NULL
    UNION ALL SELECT c.venue_id, c.created_at FROM public.clients c WHERE c.migrated_to_contact_id = p_contact_id AND c.venue_id IS NOT NULL
  ) u
  JOIN public.venues v ON v.id = u.vid
  JOIN public.contacts ct ON ct.id = p_contact_id AND ct.master_id = v.master_id
  GROUP BY u.vid
$$;

-- Repassa as referências de um contato, restritas a um conjunto de unidades, para outro contato
CREATE OR REPLACE FUNCTION public.repoint_contact_refs(p_from UUID, p_to UUID, p_venue_ids UUID[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.leads SET contact_id = p_to WHERE contact_id = p_from AND venue_id = ANY (p_venue_ids);
  UPDATE public.contracts SET contact_id = p_to WHERE contact_id = p_from AND venue_id = ANY (p_venue_ids);
  UPDATE public.proposals SET contact_id = p_to WHERE contact_id = p_from AND venue_id = ANY (p_venue_ids);
  UPDATE public.event_schedules SET contact_id = p_to WHERE contact_id = p_from AND venue_id = ANY (p_venue_ids);
  UPDATE public.fin_receivables SET contact_id = p_to WHERE contact_id = p_from AND venue_id = ANY (p_venue_ids);
  UPDATE public.fin_payables SET supplier_contact_id = p_to WHERE supplier_contact_id = p_from AND venue_id = ANY (p_venue_ids);
  UPDATE public.supplier_quotes SET contact_id = p_to WHERE contact_id = p_from AND venue_id = ANY (p_venue_ids);
  UPDATE public.clients SET migrated_to_contact_id = p_to WHERE migrated_to_contact_id = p_from AND venue_id = ANY (p_venue_ids);
  -- contact_venue_access: move sem violar (contact_id, venue_id)
  DELETE FROM public.contact_venue_access a
   WHERE a.contact_id = p_from AND a.venue_id = ANY (p_venue_ids)
     AND EXISTS (SELECT 1 FROM public.contact_venue_access b WHERE b.contact_id = p_to AND b.venue_id = a.venue_id);
  UPDATE public.contact_venue_access SET contact_id = p_to WHERE contact_id = p_from AND venue_id = ANY (p_venue_ids);
END;
$$;

CREATE OR REPLACE FUNCTION public.new_contact_code()
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  v TEXT;
BEGIN
  LOOP
    v := 'CONT-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.contacts WHERE code = v);
  END LOOP;
  RETURN v;
END;
$$;

-- 4. Divisão de um contato pelas bases das unidades que o usam ---------------------------
-- p_keep_base: força qual base fica com a ficha completa (NULL = dona = uso mais antigo).
-- Retorna quantas cópias foram criadas.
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
    UPDATE public.contacts SET contact_base_id = NULL, owner_venue_id = NULL WHERE id = p_contact_id;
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
    -- Reaproveita um contato que a base já tenha com o mesmo telefone (evita duplicar na base)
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
  END LOOP;

  RETURN v_copies;
END;
$$;

-- 5. Backfill: tudo isolado ------------------------------------------------------------
DO $$
DECLARE
  v RECORD;
BEGIN
  FOR v IN SELECT id FROM public.venues WHERE master_id IS NOT NULL LOOP
    PERFORM public.ensure_venue_share_groups(v.id);
  END LOOP;
END $$;

-- Travas antigas (por Master) saem antes da divisão; as novas (por base) entram depois.
DROP INDEX IF EXISTS public.uq_contacts_master_phone_key;
DROP INDEX IF EXISTS public.uq_contacts_master_cpf_digits;
DROP INDEX IF EXISTS public.idx_contacts_master_primary_phone;

DO $$
DECLARE
  r RECORD;
  v_total INT := 0;
BEGIN
  FOR r IN SELECT id FROM public.contacts WHERE deleted_at IS NULL AND contact_base_id IS NULL LOOP
    v_total := v_total + public.split_contact_by_base(r.id);
  END LOOP;
  RAISE NOTICE 'Divisão de contatos: % cópia(s) criada(s).', v_total;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_contacts_base_phone_key
  ON public.contacts (master_id, COALESCE(contact_base_id, '00000000-0000-0000-0000-000000000000'::uuid), primary_phone_key)
  WHERE deleted_at IS NULL AND primary_phone_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_contacts_base_cpf_digits
  ON public.contacts (master_id, COALESCE(contact_base_id, '00000000-0000-0000-0000-000000000000'::uuid), cpf_digits)
  WHERE deleted_at IS NULL AND length(cpf_digits) = 11;
CREATE UNIQUE INDEX IF NOT EXISTS uq_contacts_base_primary_phone
  ON public.contacts (master_id, COALESCE(contact_base_id, '00000000-0000-0000-0000-000000000000'::uuid), primary_phone)
  WHERE deleted_at IS NULL;

-- 6. Mudança de compartilhamento (RPC chamada pela tela do Master) -----------------------
-- p_target_venue_id: unidade com quem passar a compartilhar (entra no grupo dela). NULL = isolar.
-- p_dry_run: só calcula o efeito (para o modal de confirmação).
CREATE OR REPLACE FUNCTION public.set_venue_sharing(
  p_venue_id UUID, p_resource TEXT, p_target_venue_id UUID, p_dry_run BOOLEAN DEFAULT true
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID;
  v_from UUID;
  v_to UUID;
  v_name TEXT;
  v_cascade TEXT[] := ARRAY[]::TEXT[];
  v_dep TEXT;
  r RECORD;
  rc RECORD;
  v_merge INT := 0;
  v_move INT := 0;
  v_split INT := 0;
  v_copies INT := 0;
  v_dup UUID;
BEGIN
  IF p_resource NOT IN ('contacts', 'clients', 'suppliers', 'contracts', 'connections') THEN
    RAISE EXCEPTION 'Recurso inválido: %', p_resource;
  END IF;
  SELECT master_id, name INTO v_master, v_name FROM public.venues WHERE id = p_venue_id;
  IF v_master IS NULL THEN RAISE EXCEPTION 'Unidade não encontrada.'; END IF;
  IF NOT public.can_manage_venue_sharing(v_master) THEN
    RAISE EXCEPTION 'Somente o Master pode alterar o compartilhamento entre unidades.';
  END IF;
  IF p_target_venue_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.venues WHERE id = p_target_venue_id AND master_id = v_master) THEN
    RAISE EXCEPTION 'Só é possível compartilhar entre unidades do mesmo Master.';
  END IF;

  PERFORM public.ensure_venue_share_groups(p_venue_id);
  IF p_target_venue_id IS NOT NULL THEN PERFORM public.ensure_venue_share_groups(p_target_venue_id); END IF;

  SELECT group_id INTO v_from FROM public.venue_share_membership WHERE venue_id = p_venue_id AND resource = p_resource;
  IF p_target_venue_id IS NOT NULL THEN
    SELECT group_id INTO v_to FROM public.venue_share_membership WHERE venue_id = p_target_venue_id AND resource = p_resource;
    IF v_to = v_from THEN
      RETURN jsonb_build_object('ok', true, 'noop', true);
    END IF;
    -- Dependências: precisam já estar compartilhadas com a unidade alvo
    FOREACH v_dep IN ARRAY public.share_resource_deps(p_resource) LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.venue_share_membership a JOIN public.venue_share_membership b ON b.group_id = a.group_id
        WHERE a.venue_id = p_venue_id AND a.resource = v_dep AND b.venue_id = p_target_venue_id AND b.resource = v_dep
      ) THEN
        RETURN jsonb_build_object('ok', false, 'blocked_by', v_dep);
      END IF;
    END LOOP;
  ELSE
    IF (SELECT count(*) FROM public.venue_share_membership WHERE group_id = v_from) <= 1 THEN
      RETURN jsonb_build_object('ok', true, 'noop', true);
    END IF;
    -- Isolar: recursos que dependem deste (direta ou indiretamente) e estão compartilhados também isolam
    WITH RECURSIVE dep(res) AS (
      SELECT rr FROM unnest(ARRAY['contacts','clients','suppliers','contracts','connections']) AS t(rr)
      WHERE p_resource = ANY (public.share_resource_deps(rr))
      UNION
      SELECT t.rr FROM dep CROSS JOIN unnest(ARRAY['contacts','clients','suppliers','contracts','connections']) AS t(rr)
      WHERE dep.res = ANY (public.share_resource_deps(t.rr))
    )
    SELECT array_agg(DISTINCT dep.res) INTO v_cascade FROM dep
    WHERE EXISTS (
      SELECT 1 FROM public.venue_share_membership m1 JOIN public.venue_share_membership m2 ON m2.group_id = m1.group_id
      WHERE m1.venue_id = p_venue_id AND m1.resource = dep.res AND m2.venue_id <> p_venue_id
    );
    v_cascade := COALESCE(v_cascade, ARRAY[]::TEXT[]);
  END IF;

  -- Efeito em contatos
  IF p_resource = 'contacts' THEN
    IF p_target_venue_id IS NOT NULL THEN
      SELECT count(*) FILTER (WHERE d.id IS NOT NULL), count(*) FILTER (WHERE d.id IS NULL)
        INTO v_merge, v_move
      FROM public.contacts s
      LEFT JOIN LATERAL (
        SELECT t.id FROM public.contacts t
        WHERE t.master_id = v_master AND t.contact_base_id = v_to AND t.deleted_at IS NULL
          AND ((s.primary_phone_key IS NOT NULL AND t.primary_phone_key = s.primary_phone_key)
            OR (length(s.cpf_digits) = 11 AND t.cpf_digits = s.cpf_digits))
        LIMIT 1
      ) d ON true
      WHERE s.master_id = v_master AND s.contact_base_id = v_from AND s.deleted_at IS NULL;
    ELSE
      SELECT count(DISTINCT s.id) INTO v_split
      FROM public.contacts s
      WHERE s.master_id = v_master AND s.contact_base_id = v_from AND s.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM public.contact_venue_uses(s.id) u WHERE u.venue_id = p_venue_id);
    END IF;
  END IF;

  IF p_dry_run THEN
    RETURN jsonb_build_object('ok', true, 'dry_run', true, 'merge', v_merge, 'move', v_move, 'split', v_split, 'cascade', to_jsonb(v_cascade));
  END IF;

  IF p_target_venue_id IS NOT NULL THEN
    -- Contatos: funde duplicados no contato da base alvo e move o restante
    IF p_resource = 'contacts' THEN
      v_merge := 0;
      v_move := 0;
      FOR r IN
        SELECT s.id FROM public.contacts s
        WHERE s.master_id = v_master AND s.contact_base_id = v_from AND s.deleted_at IS NULL
      LOOP
        SELECT t.id INTO v_dup FROM public.contacts t, public.contacts s
        WHERE s.id = r.id AND t.master_id = v_master AND t.contact_base_id = v_to AND t.deleted_at IS NULL
          AND ((s.primary_phone_key IS NOT NULL AND t.primary_phone_key = s.primary_phone_key)
            OR (length(s.cpf_digits) = 11 AND t.cpf_digits = s.cpf_digits))
        LIMIT 1;
        IF v_dup IS NOT NULL THEN
          UPDATE public.contacts t SET
            email = COALESCE(t.email, s.email), cpf = COALESCE(t.cpf, s.cpf), rg = COALESCE(t.rg, s.rg),
            birth_date = COALESCE(t.birth_date, s.birth_date), secondary_phone = COALESCE(t.secondary_phone, s.secondary_phone),
            postal_code = COALESCE(t.postal_code, s.postal_code), street = COALESCE(t.street, s.street), number = COALESCE(t.number, s.number),
            complement = COALESCE(t.complement, s.complement), neighborhood = COALESCE(t.neighborhood, s.neighborhood),
            city = COALESCE(t.city, s.city), state = COALESCE(t.state, s.state), updated_at = now()
          FROM public.contacts s WHERE t.id = v_dup AND s.id = r.id;
          PERFORM public.repoint_contact_refs(r.id, v_dup, ARRAY(SELECT id FROM public.venues WHERE master_id = v_master));
          UPDATE public.contact_dependents SET parent_contact_id = v_dup WHERE parent_contact_id = r.id;
          UPDATE public.contact_dependents SET dependent_contact_id = v_dup WHERE dependent_contact_id = r.id;
          UPDATE public.referrals SET contact_id = v_dup WHERE contact_id = r.id;
          UPDATE public.survey_responses SET contact_id = v_dup WHERE contact_id = r.id;
          UPDATE public.contacts SET deleted_at = now() WHERE id = r.id;
          v_merge := v_merge + 1;
        ELSE
          UPDATE public.contacts SET contact_base_id = v_to WHERE id = r.id;
          v_move := v_move + 1;
        END IF;
        v_dup := NULL;
      END LOOP;
    END IF;
    -- Junta os grupos: a unidade e quem já compartilhava com ela passam a compartilhar com o grupo alvo
    UPDATE public.venue_share_membership SET group_id = v_to, updated_at = now() WHERE group_id = v_from;
    DELETE FROM public.venue_share_groups g WHERE g.id = v_from AND NOT EXISTS (SELECT 1 FROM public.venue_share_membership m WHERE m.group_id = g.id);
    INSERT INTO public.venue_share_changes (master_id, resource, venue_id, from_group_id, to_group_id, action, affected_count, details, changed_by)
    VALUES (v_master, p_resource, p_venue_id, v_from, v_to, 'share', v_merge + v_move,
            jsonb_build_object('target_venue_id', p_target_venue_id, 'merged', v_merge, 'moved', v_move), auth.uid());
    RETURN jsonb_build_object('ok', true, 'merge', v_merge, 'move', v_move);
  END IF;

  -- Isolar (recurso + cascata dos dependentes)
  FOR r IN SELECT unnest(array_append(v_cascade, p_resource)) AS res LOOP
    SELECT group_id INTO v_from FROM public.venue_share_membership WHERE venue_id = p_venue_id AND resource = r.res;
    IF (SELECT count(*) FROM public.venue_share_membership WHERE group_id = v_from) > 1 THEN
      INSERT INTO public.venue_share_groups (master_id, resource, name) VALUES (v_master, r.res, v_name) RETURNING id INTO v_to;
      UPDATE public.venue_share_membership SET group_id = v_to, updated_at = now() WHERE venue_id = p_venue_id AND resource = r.res;
      IF r.res = 'contacts' THEN
        -- Contatos da base antiga usados por esta unidade: dividir (quem fica com a ficha é a dona; quem sai recebe cópia)
        FOR rc IN
          SELECT s.id FROM public.contacts s
          WHERE s.master_id = v_master AND s.contact_base_id = v_from AND s.deleted_at IS NULL
            AND EXISTS (SELECT 1 FROM public.contact_venue_uses(s.id) u WHERE u.venue_id = p_venue_id)
        LOOP
          v_copies := v_copies + public.split_contact_by_base(rc.id);
        END LOOP;
      END IF;
      INSERT INTO public.venue_share_changes (master_id, resource, venue_id, from_group_id, to_group_id, action, affected_count, details, changed_by)
      VALUES (v_master, r.res, p_venue_id, v_from, v_to, CASE WHEN r.res = p_resource THEN 'isolate' ELSE 'isolate_cascade' END,
              CASE WHEN r.res = 'contacts' THEN v_copies ELSE 0 END, NULL, auth.uid());
    END IF;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'isolated', to_jsonb(array_append(v_cascade, p_resource)), 'copies', v_copies);
END;
$$;

-- 7. Segurança das tabelas novas ---------------------------------------------------------
-- Executa agora a checagem de consistência pendente do backfill (o ALTER TABLE não roda com eventos pendentes)
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE public.venue_share_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_share_membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_share_changes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='venue_share_groups' AND policyname='venue_share_groups_read_own_master') THEN
    CREATE POLICY venue_share_groups_read_own_master ON public.venue_share_groups FOR SELECT TO authenticated
      USING (master_id IN (SELECT public.current_user_master_ids()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='venue_share_membership' AND policyname='venue_share_membership_read_own_master') THEN
    CREATE POLICY venue_share_membership_read_own_master ON public.venue_share_membership FOR SELECT TO authenticated
      USING (master_id IN (SELECT public.current_user_master_ids()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='venue_share_changes' AND policyname='venue_share_changes_read_manager') THEN
    CREATE POLICY venue_share_changes_read_manager ON public.venue_share_changes FOR SELECT TO authenticated
      USING (public.can_manage_venue_sharing(master_id));
  END IF;
END $$;

-- Escrita só pelas funções acima (SECURITY DEFINER); nada de escrita direta pelo cliente.
REVOKE INSERT, UPDATE, DELETE ON public.venue_share_groups, public.venue_share_membership, public.venue_share_changes FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.split_contact_by_base(UUID, UUID) FROM anon, authenticated, public;
REVOKE ALL ON FUNCTION public.repoint_contact_refs(UUID, UUID, UUID[]) FROM anon, authenticated, public;
REVOKE ALL ON FUNCTION public.ensure_venue_share_groups(UUID) FROM anon, authenticated, public;
REVOKE ALL ON FUNCTION public.set_venue_sharing(UUID, TEXT, UUID, BOOLEAN) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.set_venue_sharing(UUID, TEXT, UUID, BOOLEAN) TO authenticated;

-- 8. Base de contatos por unidade, consultável também sem login (formulário público, app da debutante).
--    Devolve só ids de grupo: nada de dado de contato. A tabela de compartilhamento continua fechada.
CREATE OR REPLACE FUNCTION public.contact_base_ids_for_venues(p_venue_ids UUID[])
RETURNS TABLE (venue_id UUID, group_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.venue_id, m.group_id
  FROM public.venue_share_membership m
  WHERE m.resource = 'contacts' AND m.venue_id = ANY (p_venue_ids)
$$;
REVOKE ALL ON FUNCTION public.contact_base_ids_for_venues(UUID[]) FROM public;
GRANT EXECUTE ON FUNCTION public.contact_base_ids_for_venues(UUID[]) TO anon, authenticated;
