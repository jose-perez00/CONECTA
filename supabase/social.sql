-- CONECTA: vistas de historias, reacciones, grupos y notificaciones.
-- Ejecuta este archivo completo en Supabase > SQL Editor.

-- ============ QUIÉN VIO MIS HISTORIAS ============
create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);

alter table public.story_views enable row level security;

-- Solo ves las vistas de tus propias historias, y registras solo la tuya.
drop policy if exists "story_views_select_own_stories" on public.story_views;
create policy "story_views_select_own_stories" on public.story_views
for select to authenticated
using (
  exists (select 1 from public.stories s where s.id = story_id and s.user_id = auth.uid())
  or viewer_id = auth.uid()
);

drop policy if exists "story_views_insert_own" on public.story_views;
create policy "story_views_insert_own" on public.story_views
for insert to authenticated with check (auth.uid() = viewer_id);

-- ============ REACCIONES A HISTORIAS ============
create table if not exists public.story_reactions (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','haha','wow','sad','fire')),
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

alter table public.story_reactions enable row level security;

drop policy if exists "story_reactions_select_all" on public.story_reactions;
create policy "story_reactions_select_all" on public.story_reactions
for select to authenticated using (true);

drop policy if exists "story_reactions_write_own" on public.story_reactions;
create policy "story_reactions_write_own" on public.story_reactions
for all to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- ============ GRUPOS Y COMUNIDADES ============
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  cover_path text,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.group_posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '',
  media_path text,
  created_at timestamptz not null default now()
);

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_posts enable row level security;

-- Grupos: visibles para todos; solo el dueño edita/borra.
drop policy if exists "groups_select_all" on public.groups;
create policy "groups_select_all" on public.groups
for select to authenticated using (true);

drop policy if exists "groups_insert_own" on public.groups;
create policy "groups_insert_own" on public.groups
for insert to authenticated with check (auth.uid() = owner_id);

drop policy if exists "groups_update_own" on public.groups;
create policy "groups_update_own" on public.groups
for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists "groups_delete_own" on public.groups;
create policy "groups_delete_own" on public.groups
for delete to authenticated using (auth.uid() = owner_id);

-- Membresías: cualquiera autenticado ve quiénes son miembros;
-- cada uno gestiona su propia membresía.
drop policy if exists "group_members_select_all" on public.group_members;
create policy "group_members_select_all" on public.group_members
for select to authenticated using (true);

drop policy if exists "group_members_write_own" on public.group_members;
create policy "group_members_write_own" on public.group_members
for all to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- Publicaciones del grupo: visibles solo para miembros (seguridad definer para contar).
drop policy if exists "group_posts_select_members" on public.group_posts;
create policy "group_posts_select_members" on public.group_posts
for select to authenticated
using (
  exists (
    select 1 from public.group_members m
    where m.group_id = group_posts.group_id and m.user_id = auth.uid()
  )
);

drop policy if exists "group_posts_insert_member" on public.group_posts;
create policy "group_posts_insert_member" on public.group_posts
for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.group_members m
    where m.group_id = group_posts.group_id and m.user_id = auth.uid()
  )
);

drop policy if exists "group_posts_delete_own" on public.group_posts;
create policy "group_posts_delete_own" on public.group_posts
for delete to authenticated using (auth.uid() = user_id);

-- ============ NOTIFICACIONES ============
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('story_view','story_reaction','game_invite','game_result','group_join','system')),
  payload jsonb default '{}',
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx on public.notifications(user_id, read, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
for select to authenticated using (auth.uid() = user_id);

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "notifications_insert_any" on public.notifications;
create policy "notifications_insert_any" on public.notifications
for insert to authenticated with check (true);

-- Crear notificación (llamada desde el cliente al ver/reaccionar/invitar).
create or replace function public.notify(
  target uuid, kind text, actor uuid default null, payload jsonb default '{}'
) returns void language sql security definer set search_path = public
as $$
  insert into public.notifications(user_id, actor_id, kind, payload)
  values (target, actor, kind, payload);
$$;

grant execute on function public.notify(uuid, text, uuid, jsonb) to authenticated;

-- Realtime para las tres tablas.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='story_views') then
    alter publication supabase_realtime add table public.story_views;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='story_reactions') then
    alter publication supabase_realtime add table public.story_reactions;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='group_members') then
    alter publication supabase_realtime add table public.group_members;
  end if;
end $$;
