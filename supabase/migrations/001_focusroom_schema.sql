-- FocusRoom PostgreSQL & Row Level Security Schema for Supabase
-- Covers: users, rooms, room_secrets, participants, tasks, messages, sessions

create extension if not exists pgcrypto;
create schema if not exists private;

-- 1. Users profile table synchronized with Supabase auth.users
create table if not exists public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  email text not null,
  created_at timestamptz not null default now()
);

create or replace function private.handle_auth_user_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  display_name text;
begin
  display_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'utilisateur'), '@', 1)
  );

  insert into public.users (id, name, email)
  values (new.id, left(display_name, 80), coalesce(new.email, ''))
  on conflict (id) do update
    set name = excluded.name,
        email = excluded.email;

  return new;
end;
$$;

revoke all on function private.handle_auth_user_sync() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function private.handle_auth_user_sync();

-- 2. Rooms
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null default 'Salle FocusRoom',
  host_id uuid not null references public.users (id) on delete cascade,
  has_password boolean not null default false,
  preset text not null default 'classic' check (preset in ('classic', 'deep_work', 'custom')),
  focus_min integer not null default 25 check (focus_min between 1 and 180),
  break_min integer not null default 5 check (break_min between 1 and 60),
  long_break_min integer not null default 15 check (long_break_min between 1 and 90),
  cycles integer not null default 4 check (cycles between 1 and 12),
  max_participants integer not null default 12 check (max_participants between 2 and 50),
  mute_chat_in_focus boolean not null default true,
  mute_mic_in_focus boolean not null default false,
  timer_state jsonb not null default jsonb_build_object(
    'phase', 'idle',
    'phaseStartedAt', null,
    'phaseDuration', 1500000,
    'paused', false,
    'remainingWhenPaused', null,
    'cycleCount', 0,
    'completedFocusCycles', 0,
    'totalFocusMs', 0
  ),
  session_started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

-- Keep password hashes isolated from public.rooms so no client query can ever read them
create table if not exists public.room_secrets (
  room_id uuid primary key references public.rooms (id) on delete cascade,
  password_hash text not null
);

-- 3. Participants
create table if not exists public.participants (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role text not null check (role in ('host', 'participant')),
  status text not null default 'focused' check (status in ('focused', 'on_break', 'away', 'disconnected')),
  manual_away boolean not null default false,
  tab_hidden boolean not null default false,
  mic_muted boolean not null default false,
  mic_locked boolean not null default false,
  screen_sharing boolean not null default false,
  consent_accepted_at timestamptz,
  kicked boolean not null default false,
  disconnected_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- 4. Private Tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 140),
  description text not null default '',
  assigned_to uuid[] not null default '{}',
  status text not null default 'to_do' check (status in ('to_do', 'in_progress', 'done')),
  created_by uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enforce that non-host assigned participants can ONLY change task.status
create or replace function private.enforce_task_update_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_uid uuid;
  is_room_host boolean;
begin
  caller_uid := (select auth.uid());
  if caller_uid is null then
    -- Service role / trusted backend
    new.updated_at := now();
    return new;
  end if;

  select exists (
    select 1 from public.rooms r
    where r.id = old.room_id and r.host_id = caller_uid
  ) into is_room_host;

  if not is_room_host then
    if new.room_id <> old.room_id
       or new.title <> old.title
       or new.description <> old.description
       or new.assigned_to <> old.assigned_to
       or new.created_by <> old.created_by then
      raise exception 'Seul l''hôte peut modifier les détails ou l''attribution d''une tâche.';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.enforce_task_update_columns() from public, anon, authenticated;

drop trigger if exists trg_enforce_task_update_columns on public.tasks;
create trigger trg_enforce_task_update_columns
  before update on public.tasks
  for each row execute function private.enforce_task_update_columns();

-- 5. Messages (public and private)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  sender_id uuid not null references public.users (id) on delete cascade,
  recipient_id uuid references public.users (id) on delete set null,
  text text not null check (char_length(trim(text)) between 1 and 2000),
  created_at timestamptz not null default now()
);

-- 6. Session Statistics
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  focus_minutes integer not null default 0 check (focus_minutes >= 0),
  tasks_done integer not null default 0 check (tasks_done >= 0),
  date date not null default current_date,
  updated_at timestamptz not null default now(),
  unique (user_id, room_id)
);

-- Indexes (including all foreign key columns and RLS lookup columns)
create index if not exists idx_rooms_code on public.rooms (code);
create index if not exists idx_rooms_host_id on public.rooms (host_id);
create index if not exists idx_participants_user on public.participants (user_id);
create index if not exists idx_tasks_room on public.tasks (room_id);
create index if not exists idx_tasks_created_by on public.tasks (created_by);
create index if not exists idx_tasks_assigned on public.tasks using gin (assigned_to);
create index if not exists idx_messages_room_created on public.messages (room_id, created_at);
create index if not exists idx_messages_sender_id on public.messages (sender_id);
create index if not exists idx_messages_recipient_id on public.messages (recipient_id);
create index if not exists idx_sessions_user_date on public.sessions (user_id, date desc);
create index if not exists idx_sessions_room_id on public.sessions (room_id);

-- Helper functions for RLS placed in non-exposed private schema
create or replace function private.is_room_host(target_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rooms r
    where r.id = target_room_id and r.host_id = (select auth.uid())
  );
$$;

create or replace function private.is_active_participant(target_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.participants p
    where p.room_id = target_room_id
      and p.user_id = (select auth.uid())
      and p.kicked = false
  );
$$;

revoke all on function private.is_room_host(uuid) from public, anon;
revoke all on function private.is_active_participant(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_room_host(uuid) to authenticated;
grant execute on function private.is_active_participant(uuid) to authenticated;

-- Enable Row Level Security on every table
alter table public.users enable row level security;
alter table public.rooms enable row level security;
alter table public.room_secrets enable row level security;
alter table public.participants enable row level security;
alter table public.tasks enable row level security;
alter table public.messages enable row level security;
alter table public.sessions enable row level security;

-- Users RLS: own row or co-participants in same active room
create policy "users_select_own_or_roommates" on public.users
  for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.participants me
      join public.participants other on me.room_id = other.room_id
      where me.user_id = (select auth.uid())
        and me.kicked = false
        and other.user_id = public.users.id
    )
  );

create policy "users_update_own" on public.users
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Rooms RLS
create policy "rooms_select_participants" on public.rooms
  for select to authenticated
  using ((select private.is_room_host(id)) or (select private.is_active_participant(id)));

create policy "rooms_insert_host" on public.rooms
  for insert to authenticated
  with check (host_id = (select auth.uid()));

create policy "rooms_update_host" on public.rooms
  for update to authenticated
  using (host_id = (select auth.uid()))
  with check (host_id = (select auth.uid()));

-- Room secrets RLS: no client policy (service_role bypasses RLS)

-- Participants RLS
create policy "participants_select_room" on public.participants
  for select to authenticated
  using ((select private.is_room_host(room_id)) or (select private.is_active_participant(room_id)));

create policy "participants_update_host_or_self" on public.participants
  for update to authenticated
  using ((select private.is_room_host(room_id)) or (user_id = (select auth.uid()) and kicked = false))
  with check ((select private.is_room_host(room_id)) or (user_id = (select auth.uid()) and kicked = false));

-- Tasks RLS: strictly enforced private visibility
create policy "tasks_select_host_or_assignee" on public.tasks
  for select to authenticated
  using (
    (select private.is_room_host(room_id))
    or ((select private.is_active_participant(room_id)) and (select auth.uid()) = any(assigned_to))
  );

create policy "tasks_insert_host_only" on public.tasks
  for insert to authenticated
  with check ((select private.is_room_host(room_id)) and created_by = (select auth.uid()));

create policy "tasks_update_host_or_assignee" on public.tasks
  for update to authenticated
  using (
    (select private.is_room_host(room_id))
    or ((select private.is_active_participant(room_id)) and (select auth.uid()) = any(assigned_to))
  )
  with check (
    (select private.is_room_host(room_id))
    or ((select private.is_active_participant(room_id)) and (select auth.uid()) = any(assigned_to))
  );

create policy "tasks_delete_host_only" on public.tasks
  for delete to authenticated
  using ((select private.is_room_host(room_id)));

-- Messages RLS: public messages or DMs involving sender/recipient (only to/from host)
create policy "messages_select_authorized" on public.messages
  for select to authenticated
  using (
    (select private.is_active_participant(room_id))
    and (
      recipient_id is null
      or sender_id = (select auth.uid())
      or recipient_id = (select auth.uid())
    )
  );

create policy "messages_insert_authorized" on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (select private.is_active_participant(room_id))
    and (
      (
        recipient_id is not null
        and (
          (select private.is_room_host(room_id))
          or exists (
            select 1 from public.rooms r
            where r.id = room_id and r.host_id = recipient_id
          )
        )
      )
      or (
        recipient_id is null
        and (
          (select private.is_room_host(room_id))
          or exists (
            select 1 from public.rooms r
            where r.id = room_id
              and (r.mute_chat_in_focus = false or (r.timer_state ->> 'phase') <> 'focus')
          )
        )
      )
    )
  );

-- Sessions RLS
create policy "sessions_select_own_or_host" on public.sessions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_room_host(room_id)));
