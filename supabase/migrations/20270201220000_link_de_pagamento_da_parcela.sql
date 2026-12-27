-- Link de pagamento (boleto, PIX, cartão) de cada parcela: a equipe cadastra e o agente de pós-venda envia.
alter table public.fin_receivables add column if not exists payment_url text;
