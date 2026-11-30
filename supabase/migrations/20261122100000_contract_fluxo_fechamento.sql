-- ==============================================================================
-- F5 SYSTEM • FLUXO DO CONTRATO (venda -> fechamento pelo closer -> financeiro -> pos-venda)
-- - signal_amount: sinal como campo proprio do contrato
-- - payment_summary: condicao de pagamento combinada em texto
-- - fill_stage: etapa de fechamento conduzida pelo closer (pendente ... preenchido)
-- - finance_message: recado do financeiro ao devolver o contrato ao closer
-- - clients.contract_id: liga todos os cards de pos-venda ao mesmo contrato
-- - venue_events: horario passa a ser opcional (evento sem hora = dia inteiro)
-- - feature flag 'finance' desligada
-- Idempotente.
-- ==============================================================================
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS signal_amount numeric(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS payment_summary text;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS fill_stage text NOT NULL DEFAULT 'pendente';
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS finance_message text;
ALTER TABLE public.contracts ADD COLUMN IF NOT EXISTS finance_message_at timestamptz;

ALTER TABLE public.contracts DROP CONSTRAINT IF EXISTS contracts_fill_stage_check;
ALTER TABLE public.contracts ADD CONSTRAINT contracts_fill_stage_check
  CHECK (fill_stage IN ('pendente','aguardando_assinatura','juntando_documentos','preenchido'));

-- Contratos que ja passaram do fechamento (aprovados/concluidos/na mesa) ficam como preenchidos.
UPDATE public.contracts SET fill_stage = 'preenchido'
 WHERE fill_stage = 'pendente' AND approval_status IN ('approved','completed','pending_approval');

CREATE INDEX IF NOT EXISTS idx_contracts_fill_stage ON public.contracts (master_id, fill_stage);

-- Cards de pos-venda ligados ao contrato
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS contract_id uuid REFERENCES public.contracts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_clients_contract_id ON public.clients (contract_id) WHERE contract_id IS NOT NULL;
UPDATE public.clients cl SET contract_id = c.id
  FROM public.contracts c WHERE c.client_id = cl.id AND cl.contract_id IS NULL;

-- Garante existencia da tabela venue_events em bancos criados do zero via migrations
CREATE TABLE IF NOT EXISTS public.venue_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    master_id UUID REFERENCES public.collaborators(id) ON DELETE CASCADE,
    venue_id UUID REFERENCES public.venues(id) ON DELETE CASCADE,
    client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
    client_name TEXT,
    title TEXT NOT NULL,
    event_type TEXT DEFAULT '15 Anos',
    event_date DATE NOT NULL,
    start_time TEXT,
    end_time TEXT,
    guest_count INT DEFAULT 150,
    status TEXT NOT NULL DEFAULT 'scheduled',
    blocks_venue_day BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_by_id UUID,
    created_by_name TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE IF EXISTS public.venue_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "venue_events_full_access" ON public.venue_events;
CREATE POLICY "venue_events_full_access" ON public.venue_events FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
ALTER TABLE IF EXISTS public.venue_events REPLICA IDENTITY FULL;
CREATE INDEX IF NOT EXISTS idx_venue_events_master_venue_date ON public.venue_events(master_id, venue_id, event_date);
CREATE INDEX IF NOT EXISTS idx_venue_events_client ON public.venue_events(client_id) WHERE client_id IS NOT NULL;

-- Evento sem horario = dia inteiro
ALTER TABLE public.venue_events ALTER COLUMN start_time DROP DEFAULT;
ALTER TABLE public.venue_events ALTER COLUMN end_time DROP DEFAULT;

-- Financeiro entra desligado
INSERT INTO public.system_feature_flags (feature_id, name, description, category, status)
VALUES ('finance', 'Financeiro', 'Recebiveis, planos de pagamento e funil financeiro', 'Administrativo', 'disabled')
ON CONFLICT (feature_id) DO NOTHING;
