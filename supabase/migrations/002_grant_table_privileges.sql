-- Grant table privileges for Data API and backend service_role
-- (Newer Supabase projects do not auto-grant DML privileges on tables created as postgres)

grant usage on schema public to service_role, authenticated;

-- Trusted backend (service_role) needs full DML access to all FocusRoom tables
grant select, insert, update, delete on table
  public.users,
  public.rooms,
  public.room_secrets,
  public.participants,
  public.tasks,
  public.messages,
  public.sessions
to service_role;

-- Authenticated clients get least-privilege DML matching their RLS policies (never room_secrets)
grant select, update on table public.users to authenticated;
grant select, insert, update on table public.rooms to authenticated;
grant select, update on table public.participants to authenticated;
grant select, insert, update, delete on table public.tasks to authenticated;
grant select, insert on table public.messages to authenticated;
grant select on table public.sessions to authenticated;
