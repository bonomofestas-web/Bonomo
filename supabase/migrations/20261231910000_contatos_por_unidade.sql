-- Contato é da base da unidade: a ficha de uma unidade que não compartilha base com outra nunca aponta para contato da outra.
-- (Compartilhamento é o configurado em venue_share_membership, recurso 'contacts'; nunca cruza Masters.)
-- Idempotente.

-- 1) Lead apontando para contato de outra base: aponta para o contato do mesmo telefone na base certa (quando já existe)
CREATE TEMP TABLE _repoint ON COMMIT DROP AS
SELECT l.id AS lead_id, c.id AS old_contact,
       (SELECT c2.id FROM public.contacts c2
         WHERE c2.master_id = l.master_id AND c2.deleted_at IS NULL AND c2.id <> c.id
           AND c2.contact_base_id = vm.group_id AND c2.primary_phone = c.primary_phone
         ORDER BY c2.created_at LIMIT 1) AS new_contact
  FROM public.leads l
  JOIN public.contacts c ON c.id = l.contact_id AND c.master_id = l.master_id
  JOIN public.venue_share_membership vm ON vm.venue_id = l.venue_id AND vm.resource = 'contacts'
 WHERE c.contact_base_id IS DISTINCT FROM vm.group_id;

UPDATE public.leads l SET contact_id = r.new_contact
  FROM _repoint r WHERE l.id = r.lead_id AND r.new_contact IS NOT NULL;

-- 2) O contato da base certa tem acesso da unidade do lead
INSERT INTO public.contact_venue_access (master_id, contact_id, venue_id)
SELECT DISTINCT c.master_id, c.id, l.venue_id
  FROM _repoint r JOIN public.leads l ON l.id = r.lead_id JOIN public.contacts c ON c.id = l.contact_id
 WHERE r.new_contact IS NOT NULL AND l.venue_id IS NOT NULL
ON CONFLICT (contact_id, venue_id) DO NOTHING;

-- 3) Contato da base errada que ficou sem uso (nenhum lead, contrato ou dependente) sai de circulação
UPDATE public.contacts c SET deleted_at = now()
 WHERE c.deleted_at IS NULL
   AND c.id IN (SELECT old_contact FROM _repoint WHERE new_contact IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM public.leads l WHERE l.contact_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM public.contracts k WHERE k.contact_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM public.contact_dependents d WHERE d.parent_contact_id = c.id OR d.dependent_contact_id = c.id);

-- 4) Acesso de unidade que não é da base do contato e onde ele não tem lead nenhum
DELETE FROM public.contact_venue_access a
 USING public.contacts c, public.venue_share_membership vm
 WHERE c.id = a.contact_id AND vm.venue_id = a.venue_id AND vm.resource = 'contacts'
   AND c.contact_base_id IS DISTINCT FROM vm.group_id
   AND a.venue_id IS DISTINCT FROM c.owner_venue_id
   AND NOT EXISTS (SELECT 1 FROM public.leads l WHERE l.contact_id = c.id AND l.venue_id = a.venue_id);
