-- PARTIE 2/3 : Index + RLS Helper Functions + Enable RLS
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

create or replace function private.is_room_host(target_room_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.rooms r where r.id = target_room_id and r.host_id = (select auth.uid()));
$$;

create or replace function private.is_active_participant(target_room_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.participants p
    where p.room_id = target_room_id and p.user_id = (select auth.uid()) and p.kicked = false);
$$;

revoke all on function private.is_room_host(uuid) from public, anon;
revoke all on function private.is_active_participant(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_room_host(uuid) to authenticated;
grant execute on function private.is_active_participant(uuid) to authenticated;

alter table public.users enable row level security;
alter table public.rooms enable row level security;
alter table public.room_secrets enable row level security;
alter table public.participants enable row level security;
alter table public.tasks enable row level security;
alter table public.messages enable row level security;
alter table public.sessions enable row level security;
