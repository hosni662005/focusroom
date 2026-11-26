-- PARTIE 1/3 : Extension + Tables + Triggers
create extension if not exists pgcrypto;
create schema if not exists private;

create table if not exists public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  email text not null,
  created_at timestamptz not null default now()
);

create or replace function private.handle_auth_user_sync()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare display_name text;
begin
  display_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(coalesce(new.email, 'utilisateur'), '@', 1)
  );
  insert into public.users (id, name, email)
  values (new.id, left(display_name, 80), coalesce(new.email, ''))
  on conflict (id) do update set name = excluded.name, email = excluded.email;
  return new;
end;
$$;

revoke all on function private.handle_auth_user_sync() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function private.handle_auth_user_sync();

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
    'phase', 'idle', 'phaseStartedAt', null, 'phaseDuration', 1500000,
    'paused', false, 'remainingWhenPaused', null,
    'cycleCount', 0, 'completedFocusCycles', 0, 'totalFocusMs', 0
  ),
  session_started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.room_secrets (
  room_id uuid primary key references public.rooms (id) on delete cascade,
  password_hash text not null
);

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

create or replace function private.enforce_task_update_columns()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare caller_uid uuid; is_room_host boolean;
begin
  caller_uid := (select auth.uid());
  if caller_uid is null then new.updated_at := now(); return new; end if;
  select exists (select 1 from public.rooms r where r.id = old.room_id and r.host_id = caller_uid) into is_room_host;
  if not is_room_host then
    if new.room_id <> old.room_id or new.title <> old.title or new.description <> old.description
       or new.assigned_to <> old.assigned_to or new.created_by <> old.created_by then
      raise exception 'Seul l''hôte peut modifier les détails ou l''attribution d''une tâche.';
    end if;
  end if;
  new.updated_at := now(); return new;
end;
$$;

revoke all on function private.enforce_task_update_columns() from public, anon, authenticated;
drop trigger if exists trg_enforce_task_update_columns on public.tasks;
create trigger trg_enforce_task_update_columns
  before update on public.tasks
  for each row execute function private.enforce_task_update_columns();

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  sender_id uuid not null references public.users (id) on delete cascade,
  recipient_id uuid references public.users (id) on delete set null,
  text text not null check (char_length(trim(text)) between 1 and 2000),
  created_at timestamptz not null default now()
);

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
