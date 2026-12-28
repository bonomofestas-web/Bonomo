-- Telefone dos documentos passa a ser o número do Fiore (o mesmo do suporte). Idempotente.
UPDATE public.saas_legal_settings SET phone = '(21) 99700-6264', updated_at = now() WHERE id = 1 AND phone IS DISTINCT FROM '(21) 99700-6264';
