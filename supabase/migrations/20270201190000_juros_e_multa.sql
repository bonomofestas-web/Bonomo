-- Baixa com atraso: o juro/multa recebido fica separado do valor da parcela, e cada contrato guarda as próprias taxas.
alter table public.fin_transactions add column if not exists interest_amount numeric(14,2) not null default 0 check (interest_amount >= 0);
comment on column public.fin_transactions.interest_amount is 'Juros e multa contidos em gross_amount. Não abatem a parcela.';
alter table public.contracts add column if not exists late_terms jsonb;
comment on column public.contracts.late_terms is 'Atraso: {finePct: multa única, monthlyPct: juros ao mês (proporcional por dia)}.';
notify pgrst, 'reload schema';
