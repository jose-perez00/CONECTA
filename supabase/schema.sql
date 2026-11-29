-- CONECTA: esquema inicial para Supabase
-- Ejecuta este archivo completo en Supabase > SQL Editor.
-- Crea perfiles, publicaciones, likes y almacenamiento privado.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Usuario',
  city text,
  bio text,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '',
  media_path text,
  media_type text check (media_type in ('image','video') or media_type is null),
  created_at timestamptz not null default now(),
  constraint posts_content_or_media check (length(trim(content)) > 0 or media_path is not null)
);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);

create index if not exists posts_created_at_idx on public.posts(created_at desc);
create index if not exists posts_user_id_idx on public.posts(user_id);

-- Crear perfil automáticamente al registrarse
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles(id,display_name)
  values(new.id, coalesce(new.raw_user_meta_data->>'display_name','Usuario'))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;

-- Perfiles visibles para usuarios autenticados; cada usuario edita solo el suyo.
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles
for select to authenticated using (true);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
for insert to authenticated with check (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- Publicaciones: usuarios autenticados pueden leer; solo el dueño crea/edita/borra.
drop policy if exists "posts_select_authenticated" on public.posts;
create policy "posts_select_authenticated" on public.posts
for select to authenticated using (true);
drop policy if exists "posts_insert_own" on public.posts;
create policy "posts_insert_own" on public.posts
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "posts_update_own" on public.posts;
create policy "posts_update_own" on public.posts
for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "posts_delete_own" on public.posts;
create policy "posts_delete_own" on public.posts
for delete to authenticated using (auth.uid() = user_id);

-- Likes: el usuario solo puede crear o quitar sus propios likes.
drop policy if exists "likes_select_authenticated" on public.post_likes;
create policy "likes_select_authenticated" on public.post_likes
for select to authenticated using (true);
drop policy if exists "likes_insert_own" on public.post_likes;
create policy "likes_insert_own" on public.post_likes
for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "likes_delete_own" on public.post_likes;
create policy "likes_delete_own" on public.post_likes
for delete to authenticated using (auth.uid() = user_id);

-- Bucket privado para fotos y videos.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('conecta-media','conecta-media',false,52428800,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public=false,file_size_limit=52428800;

drop policy if exists "conecta_media_read_auth" on storage.objects;
create policy "conecta_media_read_auth" on storage.objects
for select to authenticated using (bucket_id='conecta-media');
drop policy if exists "conecta_media_upload_own_folder" on storage.objects;
create policy "conecta_media_upload_own_folder" on storage.objects
for insert to authenticated with check (
  bucket_id='conecta-media' and (storage.foldername(name))[1]=auth.uid()::text
);
drop policy if exists "conecta_media_update_own_folder" on storage.objects;
create policy "conecta_media_update_own_folder" on storage.objects
for update to authenticated using (
  bucket_id='conecta-media' and (storage.foldername(name))[1]=auth.uid()::text
) with check (
  bucket_id='conecta-media' and (storage.foldername(name))[1]=auth.uid()::text
);
drop policy if exists "conecta_media_delete_own_folder" on storage.objects;
create policy "conecta_media_delete_own_folder" on storage.objects
for delete to authenticated using (
  bucket_id='conecta-media' and (storage.foldername(name))[1]=auth.uid()::text
);

-- ============================================
-- AMISTADES: solicitudes y amigos
-- ============================================
create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  message text,
  status text not null default 'pending'
    check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  constraint friend_requests_no_self check (requester_id <> receiver_id),
  constraint friend_requests_unique_pair unique (requester_id, receiver_id)
);

create index if not exists friend_requests_receiver_idx
  on public.friend_requests(receiver_id, status);
create index if not exists friend_requests_requester_idx
  on public.friend_requests(requester_id, status);

alter table public.friend_requests enable row level security;

drop policy if exists "friend_requests_select_parties" on public.friend_requests;
create policy "friend_requests_select_parties" on public.friend_requests
for select to authenticated
using (auth.uid() = requester_id or auth.uid() = receiver_id);

drop policy if exists "friend_requests_insert_own" on public.friend_requests;
create policy "friend_requests_insert_own" on public.friend_requests
for insert to authenticated
with check (auth.uid() = requester_id and receiver_id <> requester_id);

drop policy if exists "friend_requests_update_receiver" on public.friend_requests;
create policy "friend_requests_update_receiver" on public.friend_requests
for update to authenticated
using (auth.uid() = receiver_id)
with check (auth.uid() = receiver_id);

drop policy if exists "friend_requests_delete_parties" on public.friend_requests;
create policy "friend_requests_delete_parties" on public.friend_requests
for delete to authenticated
using (auth.uid() = requester_id or auth.uid() = receiver_id);

-- ============================================
-- MENSAJES: conversaciones y chat privado
-- ============================================
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_one uuid not null references public.profiles(id) on delete cascade,
  user_two uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint conversations_no_self check (user_one <> user_two),
  constraint conversations_unique_pair unique (user_one, user_two)
);

create index if not exists conversations_users_idx
  on public.conversations(user_one, user_two);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text,
  image_path text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint messages_content_or_image
    check (content is not null or image_path is not null)
);

create index if not exists messages_conversation_idx
  on public.messages(conversation_id, created_at);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

-- Solo los participantes ven su conversación.
drop policy if exists "conversations_select_parties" on public.conversations;
create policy "conversations_select_parties" on public.conversations
for select to authenticated
using (auth.uid() = user_one or auth.uid() = user_two);

drop policy if exists "conversations_insert_participant" on public.conversations;
create policy "conversations_insert_participant" on public.conversations
for insert to authenticated
with check (auth.uid() = user_one or auth.uid() = user_two);

-- Solo los participantes ven los mensajes de su conversación.
drop policy if exists "messages_select_parties" on public.messages;
create policy "messages_select_parties" on public.messages
for select to authenticated
using (
  exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id
      and (c.user_one = auth.uid() or c.user_two = auth.uid())
  )
);

drop policy if exists "messages_insert_sender" on public.messages;
create policy "messages_insert_sender" on public.messages
for insert to authenticated
with check (
  sender_id = auth.uid()
  and exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and (c.user_one = auth.uid() or c.user_two = auth.uid())
  )
);

drop policy if exists "messages_update_receiver" on public.messages;
create policy "messages_update_receiver" on public.messages
for update to authenticated
using (
  exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id
      and c.user_two = auth.uid()
      and messages.sender_id <> auth.uid()
  )
);

-- Permite abrir una conversación solo con amigos aceptados.
create or replace function public.can_message_friend(target uuid)
returns boolean language sql security definer set search_path = public
as $$
  select exists (
    select 1 from public.friend_requests
    where status = 'accepted'
      and (
        (requester_id = auth.uid() and receiver_id = target)
        or (receiver_id = auth.uid() and requester_id = target)
      )
  );
$$;

-- ============================================
-- CONOCER PERSONAS: campos de presentación e intereses
-- ============================================
alter table public.profiles
  add column if not exists birth_year int;
alter table public.profiles
  add column if not exists seeking text
    check (seeking in ('amistad','noviazgo','seria') or seeking is null);

create table if not exists public.profile_interests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  constraint profile_interests_no_self check (sender_id <> receiver_id),
  constraint profile_interests_unique unique (sender_id, receiver_id)
);

create index if not exists profile_interests_receiver_idx
  on public.profile_interests(receiver_id, status);

alter table public.profile_interests enable row level security;

drop policy if exists "interests_select_parties" on public.profile_interests;
create policy "interests_select_parties" on public.profile_interests
for select to authenticated
using (auth.uid() = sender_id or auth.uid() = receiver_id);

drop policy if exists "interests_insert_sender" on public.profile_interests;
create policy "interests_insert_sender" on public.profile_interests
for insert to authenticated
with check (auth.uid() = sender_id and receiver_id <> sender_id);

drop policy if exists "interests_update_receiver" on public.profile_interests;
create policy "interests_update_receiver" on public.profile_interests
for update to authenticated
using (auth.uid() = receiver_id)
with check (auth.uid() = receiver_id);

drop policy if exists "interests_delete_sender" on public.profile_interests;
create policy "interests_delete_sender" on public.profile_interests
for delete to authenticated
using (auth.uid() = sender_id or auth.uid() = receiver_id);

-- ============================================
-- MI PERFIL: campos extra y galería de fotos
-- ============================================
alter table public.profiles
  add column if not exists cover_path text;
alter table public.profiles
  add column if not exists relationship_status text;
alter table public.profiles
  add column if not exists interests text[] default '{}';

create table if not exists public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  photo_path text not null,
  created_at timestamptz not null default now()
);

alter table public.profile_photos enable row level security;

drop policy if exists "profile_photos_select_own" on public.profile_photos;
create policy "profile_photos_select_own" on public.profile_photos
for select to authenticated using (auth.uid() = user_id);

drop policy if exists "profile_photos_insert_own" on public.profile_photos;
create policy "profile_photos_insert_own" on public.profile_photos
for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "profile_photos_delete_own" on public.profile_photos;
create policy "profile_photos_delete_own" on public.profile_photos
for delete to authenticated using (auth.uid() = user_id);

-- Permite leer la foto de perfil de otros usuarios (para "Conocer personas" y Amigos).
drop policy if exists "conecta_media_read_profiles" on storage.objects;
create policy "conecta_media_read_profiles" on storage.objects
for select to authenticated using (bucket_id='conecta-media');

-- Activar actualizaciones en tiempo real para el muro de publicaciones.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'posts'
  ) then
    alter publication supabase_realtime add table public.posts;
  end if;
end $$;
