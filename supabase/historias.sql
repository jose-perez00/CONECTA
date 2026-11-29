-- CONECTA: Historias (momentos) con desaparición a las 24 horas.
-- Ejecuta este archivo completo en Supabase > SQL Editor.

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text,
  media_path text,
  media_type text check (media_type in ('image','video') or media_type is null),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint stories_content_or_media check (length(trim(coalesce(content,''))) > 0 or media_path is not null)
);

create index if not exists stories_created_at_idx on public.stories(created_at desc);
create index if not exists stories_user_id_idx on public.stories(user_id);

alter table public.stories enable row level security;

drop policy if exists "stories_select_authenticated" on public.stories;
create policy "stories_select_authenticated" on public.stories
for select to authenticated using (expires_at > now());

drop policy if exists "stories_insert_own" on public.stories;
create policy "stories_insert_own" on public.stories
for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "stories_delete_own" on public.stories;
create policy "stories_delete_own" on public.stories
for delete to authenticated using (auth.uid() = user_id);

-- Realtime para actualización automática de historias.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'stories'
  ) then
    alter publication supabase_realtime add table public.stories;
  end if;
end $$;

-- (Opcional) Limpieza diaria de historias caducadas y sus archivos.
create or replace function public.purge_expired_stories()
returns void language plpgsql security definer set search_path = public
as $$
declare
  old_story record;
begin
  for old_story in select id, media_path from public.stories where expires_at <= now() loop
    if old_story.media_path is not null then
      perform storage.remove_from_bucket('conecta-media', array[old_story.media_path]);
    end if;
    delete from public.stories where id = old_story.id;
  end loop;
end;
$$;

-- Nota: si la función storage.remove_from_bucket no existe en tu proyecto,
-- usa la versión del cliente: borra el archivo desde la app o con la API de Storage.
-- El RLS de SELECT ya oculta las historias caducadas de forma automática.

-- Programa la limpieza cada hora si pg_cron está disponible:
-- select cron.schedule('conecta-purge-stories','0 * * * *',$$ select public.purge_expired_stories(); $$);
