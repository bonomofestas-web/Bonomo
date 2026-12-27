-- Online volta a ser o tempo com o sistema aberto (offline não conta). Desfaz a regra "da entrada à saída".
drop trigger if exists trg_f5_usage_online_window on public.collaborator_usage_daily;
drop function if exists public.f5_usage_online_window();
