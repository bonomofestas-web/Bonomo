-- Online passa a ser o período da entrada à saída do dia (igual a produtivo + sem ação + inatividade), em todas as telas.
-- Vale também para os dias já gravados, que têm entrada e saída. Idempotente.

create or replace function public.f5_usage_online_window()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  new.online_seconds := least(86400, greatest(coalesce(new.productive_seconds, 0),
    coalesce(round(extract(epoch from (new.last_seen_at - new.first_seen_at)))::int, 0)));
  return new;
end $$;

drop trigger if exists trg_f5_usage_online_window on public.collaborator_usage_daily;
create trigger trg_f5_usage_online_window
  before insert or update on public.collaborator_usage_daily
  for each row execute function public.f5_usage_online_window();

-- A entrada e a saída passam a seguir o horário real do intervalo (antes a entrada era a hora do primeiro envio)
do $$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'f5_activity_add' limit 1;
  if v_def is null or position('first_seen_at' in v_def) > 0 then return; end if;
  v_def := replace(v_def, 'day, online_seconds, productive_seconds, by_view)', 'day, online_seconds, productive_seconds, by_view, first_seen_at, last_seen_at)');
  v_def := replace(v_def, 'ELSE jsonb_build_object(s.v, v_pr) END)', 'ELSE jsonb_build_object(s.v, v_pr) END, s.f, s.t)');
  v_def := replace(v_def, 'last_seen_at = now();', 'first_seen_at = LEAST(u.first_seen_at, s.f),
                last_seen_at = GREATEST(u.last_seen_at, s.t);');
  execute v_def;
end $$;

update public.collaborator_usage_daily set online_seconds = online_seconds;
notify pgrst, 'reload schema';
