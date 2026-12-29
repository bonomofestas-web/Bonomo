-- Convite só por e-mail. Nome, telefone, foto e e-mail são dados da própria pessoa: a tela de outra pessoa
-- não grava nem altera. Quem é novo preenche no primeiro acesso. Idempotente.

alter table public.collaborators add column if not exists needs_profile boolean not null default false;

-- Escrita direta da tela (current_user = authenticated). Funções do banco e o servidor não passam por aqui.
-- SECURITY INVOKER de propósito: é o current_user que distingue os dois casos.
create or replace function public.f5_guard_personal_data()
returns trigger language plpgsql set search_path = public as $$
declare v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if current_user <> 'authenticated' or coalesce(new.is_agent, false) then return new; end if;
  if tg_op = 'INSERT' then
    if coalesce(new.email, '') <> '' and lower(new.email) <> v_me then
      new.name := split_part(new.email, '@', 1); new.phone := null; new.avatar_url := null; new.needs_profile := true;
    end if;
  elsif coalesce(old.email, '') <> '' and lower(old.email) <> v_me then
    new.name := old.name; new.phone := old.phone; new.avatar_url := old.avatar_url; new.needs_profile := old.needs_profile;
    if lower(coalesce(new.email, '')) <> lower(old.email) then new.email := old.email; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_f5_guard_personal_data on public.collaborators;
create trigger trg_f5_guard_personal_data before insert or update of name, phone, avatar_url, email, needs_profile
  on public.collaborators for each row execute function public.f5_guard_personal_data();

-- Aceite do convite: vale o perfil que a própria pessoa já tem (o mais recente e completo)
do $mig$
declare d text;
begin
  select pg_get_functiondef('public.space_answer_invite(uuid,boolean)'::regprocedure) into d;
  d := replace(d, 'WHERE lower(c.email) = v_email ORDER BY c.created_at LIMIT 1;',
                  'WHERE lower(c.email) = v_email ORDER BY c.needs_profile, c.updated_at DESC NULLS LAST LIMIT 1;');
  d := replace(d, 'COALESCE(i.name, v_name, split_part', 'COALESCE(v_name, i.name, split_part');
  if position('c.needs_profile' in d) = 0 or position('COALESCE(v_name, i.name' in d) = 0 then
    raise exception 'space_answer_invite mudou: ajuste a migração';
  end if;
  execute d;
end $mig$;

notify pgrst, 'reload schema';
