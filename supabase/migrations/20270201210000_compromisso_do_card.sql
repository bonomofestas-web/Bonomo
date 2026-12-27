-- Compromisso de um card do pós-venda (contrato ou cliente). A coluna debutante_id só aceita debutante e recusava o cliente.
alter table public.appointments add column if not exists client_id uuid references public.clients(id) on delete cascade;
create index if not exists idx_appointments_client on public.appointments (client_id) where client_id is not null;
