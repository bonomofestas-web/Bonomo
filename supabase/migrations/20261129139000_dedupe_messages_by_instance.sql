-- ==============================================================================
-- F5 SYSTEM • LIMPEZA DE MENSAGENS DUPLICADAS POR INSTÂNCIA
-- Data: 2026-11-29 • Rodar ANTES de 20261129140000_whatsapp_integrity.sql
--
-- Regra do sistema: a INSTÂNCIA define o lugar. Mensagem da instância X pertence ao funil vinculado a X.
-- Mesma instância = uma coisa só; instâncias diferentes = lugares diferentes.
-- Remove a cópia gravada em lead de OUTRO funil somente quando a mesma mensagem (origem + messageId)
-- já existe no lead do funil da instância. Não apaga leads. Duplicatas fora dessa regra ficam
-- e a migração de integridade avisa (NOTICE) sem criar a trava única.
--
-- Idempotente.
-- ==============================================================================

DELETE FROM public.lead_activities a
USING public.leads l, public.sources s
WHERE a.lead_id = l.id
  AND s.id::text = a.metadata->>'senderSourceId'
  AND s.funnel_id IS NOT NULL
  AND l.funnel_id::text <> s.funnel_id::text
  AND a.metadata->>'messageId' IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.lead_activities b
    JOIN public.leads lb ON lb.id = b.lead_id
    WHERE b.id <> a.id
      AND b.metadata->>'senderSourceId' = a.metadata->>'senderSourceId'
      AND b.metadata->>'messageId' = a.metadata->>'messageId'
      AND lb.funnel_id::text = s.funnel_id::text
  );
