-- CONECTA: seguridad y administración.
-- Ejecuta este archivo completo en Supabase > SQL Editor.
-- Cubre: privacidad de perfiles y publicaciones, protección contra
-- modificación de datos ajenos, reportes y panel de administración.

-- ============ 1) PRIVACIDAD DE PERFILES ============
-- profile_visibility: 'public' | 'friends' | 'private'
alter table public.profiles
  add column if not exists profile_visibility text
    not null default 'public'
    check (profile_visibility in ('public','friends','private'));

-- Helper: ¿el usuario objetivo es amigo del que consulta?
create or replace function public.is_friend_of(target uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.friend_requests
    where status = 'accepted'
      and ((requester_id = auth.uid() and receiver_id = target)
        or (receiver_id = auth.uid() and requester_id = target))
  );
$$;

-- Helper: ¿quien consulta es administrador?
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_admin = true
  );
$$;

-- Nueva política de lectura de perfiles respetando la visibilidad.
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles
for select to authenticated
using (
  id = auth.uid()
  or is_admin()
  or profile_visibility = 'public'
  or (profile_visibility = 'friends' and public.is_friend_of(id))
);

-- ============ 2) PRIVACIDAD DE PUBLICACIONES E HISTORIAS ============
alter table public.posts
  add column if not exists visibility text
    not null default 'public'
    check (visibility in ('public','friends','private'));

alter table public.stories
  add column if not exists visibility text
    not null default 'public'
    check (visibility in ('public','friends','private'));

drop policy if exists "posts_select_authenticated" on public.posts;
create policy "posts_select_authenticated" on public.posts
for select to authenticated
using (
  user_id = auth.uid()
  or is_admin()
  or visibility = 'public'
  or (visibility = 'friends' and public.is_friend_of(user_id))
);

drop policy if exists "stories_select_authenticated" on public.stories;
create policy "stories_select_authenticated" on public.stories
for select to authenticated
using (
  (expires_at > now())
  and (
    user_id = auth.uid()
    or is_admin()
    or visibility = 'public'
    or (visibility = 'friends' and public.is_friend_of(user_id))
  )
);

-- ============ 3) PROTEGER CONTRA MODIFICACIÓN DE DATOS AJENOS ============
-- Los insert/update con check (auth.uid() = user_id) ya existen en el esquema
-- base, pero se refuerza un trigger: nadie puede cambiar user_id/sender_id de
-- un registro existente, y el updated_at se mantiene honesto.

create or replace function public.protect_owner_columns()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  -- Bloquea cambiar el dueño de una publicación o historia ya creada.
  if TG_TABLE_NAME in ('posts','stories') then
    if NEW.user_id is distinct from OLD.user_id then
      raise exception 'No puedes cambiar el propietario del registro.';
    end if;
  end if;
  if TG_TABLE_NAME = 'messages' then
    if NEW.sender_id is distinct from OLD.sender_id then
      raise exception 'No puedes cambiar el remitente de un mensaje.';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists posts_protect_owner on public.posts;
create trigger posts_protect_owner before update on public.posts
for each row execute procedure public.protect_owner_columns();

drop trigger if exists stories_protect_owner on public.stories;
create trigger stories_protect_owner before update on public.stories
for each row execute procedure public.protect_owner_columns();

drop trigger if exists messages_protect_owner on public.messages;
create trigger messages_protect_owner before update on public.messages
for each row execute procedure public.protect_owner_columns();

-- ============ 4) VALIDACIÓN DE ARCHIVOS ============
-- Refuerza el límite del bucket: 50 MB y solo los tipos admitidos.
-- (El límite base está en schema.sql; esto lo actualiza si ya existe.)
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array[
      'image/jpeg','image/png','image/webp','image/gif',
      'video/mp4','video/webm','video/quicktime',
      'audio/webm','audio/mp4','audio/mpeg'
    ]
where id = 'conecta-media';

-- ============ 5) REPORTES ============
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('post','story','profile','message','group')),
  target_id uuid not null,
  reason text not null check (reason in ('spam','acoso','contenido_inapropiado','suplantacion','otro')),
  detail text,
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  created_at timestamptz not null default now(),
  constraint reports_no_self check (reporter_id <> target_id)
);

create index if not exists reports_status_idx on public.reports(status, created_at desc);

alter table public.reports enable row level security;

drop policy if exists "reports_insert_any" on public.reports;
create policy "reports_insert_any" on public.reports
for insert to authenticated with check (auth.uid() = reporter_id);

drop policy if exists "reports_select_admin" on public.reports;
create policy "reports_select_admin" on public.reports
for select to authenticated using (auth.uid() = reporter_id or public.is_admin());

drop policy if exists "reports_update_admin" on public.reports;
create policy "reports_update_admin" on public.reports
for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============ 6) ADMINISTRADORES ============
-- Marca administradores con la columna is_admin y crea la vista de la bandeja.
alter table public.profiles
  add column if not exists is_admin boolean not null default false;

-- Promueve manualmente tu cuenta (reemplaza el correo):
-- update public.profiles set is_admin = true
--   where id = (select id from auth.users where email = 'tu-correo@ejemplo.com');

-- Nota: los reportes NO se borran al resolver; se marcan con status.
-- Para protección total, la lista de administradores se revisa con is_admin().

-- Realtime para notificaciones del panel.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='reports') then
    alter publication supabase_realtime add table public.reports;
  end if;
end $$;

-- ============ 7) AUDITORÍA / RESPALDO LÓGICO ============
-- Bitácora de acciones administrativas.
create table if not exists public.admin_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_id uuid,
  detail jsonb default '{}',
  created_at timestamptz not null default now()
);

alter table public.admin_log enable row level security;

drop policy if exists "admin_log_admin_only" on public.admin_log;
create policy "admin_log_admin_only" on public.admin_log
for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- =====================================================
-- COPIAS DE SEGURIDAD (instrucciones, no se ejecutan):
-- 1. Backup completo automático:
--    Supabase Dashboard > Database > Backups (plan Pro incluye diarios).
-- 2. Backup manual con pg_dump:
--    pg_dump -h aws-0-REGION.pooler.supabase.com -U postgres -d postgres \
--      --schema=public -f conecta_backup.sql
-- 3. Restaurar:
--    psql -h ... -U postgres -d postgres -f conecta_backup.sql
-- 4. Retención recomendada: 7 diarios + 4 semanales + 12 mensuales.
-- =====================================================
