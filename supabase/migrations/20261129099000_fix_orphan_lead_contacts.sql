-- Leads apontando para contato que não existe mais (vínculo quebrado já existente na produção).
-- A migração 20261129140000 reescreve a tabela leads; depois disso, na mesma transação, o banco volta a conferir
-- a chave estrangeira contact_id e recusa esses registros. Rodar ANTES das demais.
-- Religa ao contato do mesmo Master com o mesmo telefone, se existir; senão deixa o lead sem contato.
-- Idempotente.

UPDATE public.leads l
SET contact_id = (
  SELECT c.id FROM public.contacts c
  WHERE c.master_id = l.master_id
    AND c.deleted_at IS NULL
    AND public.phone_match_key(c.primary_phone) IS NOT NULL
    AND public.phone_match_key(c.primary_phone) = public.phone_match_key(l.phone)
  ORDER BY c.created_at
  LIMIT 1
)
WHERE l.contact_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = l.contact_id);

-- Acessos por unidade de contatos que não existem mais (sobras sem efeito)
DELETE FROM public.contact_venue_access a
WHERE NOT EXISTS (SELECT 1 FROM public.contacts c WHERE c.id = a.contact_id);
