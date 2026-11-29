-- CONECTA: juegos sociales (trivias y retos entre amigos).
-- Ejecuta este archivo completo en Supabase > SQL Editor.

-- Preguntas de trivia. Cualquier autenticado puede leerlas; solo puedes
-- crear las tuyas (para retos personalizados entre amigos).
create table if not exists public.trivia_questions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references public.profiles(id) on delete set null,
  category text not null default 'general',
  question text not null,
  options text[] not null check (array_length(options, 1) between 2 and 4),
  answer_index int not null check (answer_index between 0 and 3),
  difficulty text not null default 'facil' check (difficulty in ('facil','media','dificil')),
  created_at timestamptz not null default now()
);

create index if not exists trivia_questions_category_idx
  on public.trivia_questions(category);

alter table public.trivia_questions enable row level security;

drop policy if exists "trivia_read_all" on public.trivia_questions;
create policy "trivia_read_all" on public.trivia_questions
for select to authenticated using (true);

drop policy if exists "trivia_insert_own" on public.trivia_questions;
create policy "trivia_insert_own" on public.trivia_questions
for insert to authenticated with check (auth.uid() = author_id);

drop policy if exists "trivia_delete_own" on public.trivia_questions;
create policy "trivia_delete_own" on public.trivia_questions
for delete to authenticated using (auth.uid() = author_id);

-- Partidas: trivias o retos entre dos amigos.
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'trivia' check (kind in ('trivia','reto')),
  player_one uuid not null references public.profiles(id) on delete cascade,
  player_two uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting','playing','finished')),
  question_ids uuid[] default '{}',
  answers jsonb default '{}',   -- { "<user_id>": [idx, ...] }
  scores jsonb default '{}',    -- { "<user_id>": puntos }
  challenge text,               -- texto del reto (kind = 'reto')
  winner uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint games_no_self check (player_one <> player_two)
);

create index if not exists games_players_idx on public.games(player_one, player_two, status);

alter table public.games enable row level security;

drop policy if exists "games_select_players" on public.games;
create policy "games_select_players" on public.games
for select to authenticated
using (auth.uid() = player_one or auth.uid() = player_two);

drop policy if exists "games_insert_player_one" on public.games;
create policy "games_insert_player_one" on public.games
for insert to authenticated with check (auth.uid() = player_one);

drop policy if exists "games_update_players" on public.games;
create policy "games_update_players" on public.games
for update to authenticated
using (auth.uid() = player_one or auth.uid() = player_two)
with check (auth.uid() = player_one or auth.uid() = player_two);

drop policy if exists "games_delete_players" on public.games;
create policy "games_delete_players" on public.games
for delete to authenticated
using (auth.uid() = player_one or auth.uid() = player_two);

-- Permite abrir un juego solo con amigos aceptados.
create or replace function public.can_play_friend(target uuid)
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

-- Pregunta de ejemplo para probar la trivia.
insert into public.trivia_questions(category, question, options, answer_index, difficulty)
select 'general', '¿Cuál es el río más largo del mundo?',
  array['Nilo','Amazonas','Yangtsé','Misisipi'], 1, 'facil'
where not exists (select 1 from public.trivia_questions);

-- Realtime para actualización automática de las partidas.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'games'
  ) then
    alter publication supabase_realtime add table public.games;
  end if;
end $$;
