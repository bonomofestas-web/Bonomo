-- Cliente ativo: card do pos-venda de quem compra sem contrato (salao, barbearia, servicos). So adiciona coluna.
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS no_contract boolean NOT NULL DEFAULT false;
