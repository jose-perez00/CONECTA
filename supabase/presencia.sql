-- CONECTA: presencia de usuarios (conectados ahora).
-- Ejecuta este archivo completo en Supabase > SQL Editor.

create table if not exists public.presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.presence enable row level security;

-- Cada usuario escribe solo su propia presencia (insert y update).
drop policy if exists "presence_write_own" on public.presence;
create policy "presence_write_own" on public.presence
for all to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- Todos los autenticados pueden ver quién está conectado.
drop policy if exists "presence_read_all" on public.presence;
create policy "presence_read_all" on public.presence
for select to authenticated using (true);

-- Actualiza last_seen de forma atómica (upsert).
create or replace function public.presence_ping()
returns void language sql security definer set search_path = public
as $$
  insert into public.presence(user_id, last_seen, updated_at)
  values (auth.uid(), now(), now())
  on conflict (user_id) do update set last_seen = now(), updated_at = now();
$$;

grant execute on function public.presence_ping() to authenticated;

-- Realtime para actualización automática de la lista de conectados.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'presence'
  ) then
    alter publication supabase_realtime add table public.presence;
  end if;
end $$;

-- (Opcional) Limpieza de filas antiguas si pg_cron está disponible:
-- select cron.schedule('conecta-purge-presence','0 * * * *',
--   $$ delete from public.presence where last_seen < now() - interval '7 days'; $$);
