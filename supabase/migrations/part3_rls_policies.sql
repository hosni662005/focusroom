-- PARTIE 3/3 : RLS Policies
create policy "users_select_own_or_roommates" on public.users for select to authenticated
  using (
    id = (select auth.uid()) or exists (
      select 1 from public.participants me
      join public.participants other on me.room_id = other.room_id
      where me.user_id = (select auth.uid()) and me.kicked = false and other.user_id = public.users.id
    )
  );

create policy "users_update_own" on public.users for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "rooms_select_participants" on public.rooms for select to authenticated
  using ((select private.is_room_host(id)) or (select private.is_active_participant(id)));

create policy "rooms_insert_host" on public.rooms for insert to authenticated
  with check (host_id = (select auth.uid()));

create policy "rooms_update_host" on public.rooms for update to authenticated
  using (host_id = (select auth.uid())) with check (host_id = (select auth.uid()));

create policy "participants_select_room" on public.participants for select to authenticated
  using ((select private.is_room_host(room_id)) or (select private.is_active_participant(room_id)));

create policy "participants_update_host_or_self" on public.participants for update to authenticated
  using ((select private.is_room_host(room_id)) or (user_id = (select auth.uid()) and kicked = false))
  with check ((select private.is_room_host(room_id)) or (user_id = (select auth.uid()) and kicked = false));

create policy "tasks_select_host_or_assignee" on public.tasks for select to authenticated
  using (
    (select private.is_room_host(room_id))
    or ((select private.is_active_participant(room_id)) and (select auth.uid()) = any(assigned_to))
  );

create policy "tasks_insert_host_only" on public.tasks for insert to authenticated
  with check ((select private.is_room_host(room_id)) and created_by = (select auth.uid()));

create policy "tasks_update_host_or_assignee" on public.tasks for update to authenticated
  using (
    (select private.is_room_host(room_id))
    or ((select private.is_active_participant(room_id)) and (select auth.uid()) = any(assigned_to))
  )
  with check (
    (select private.is_room_host(room_id))
    or ((select private.is_active_participant(room_id)) and (select auth.uid()) = any(assigned_to))
  );

create policy "tasks_delete_host_only" on public.tasks for delete to authenticated
  using ((select private.is_room_host(room_id)));

create policy "messages_select_authorized" on public.messages for select to authenticated
  using (
    (select private.is_active_participant(room_id))
    and (recipient_id is null or sender_id = (select auth.uid()) or recipient_id = (select auth.uid()))
  );

create policy "messages_insert_authorized" on public.messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (select private.is_active_participant(room_id))
    and (
      (recipient_id is not null and (
        (select private.is_room_host(room_id))
        or exists (select 1 from public.rooms r where r.id = room_id and r.host_id = recipient_id)
      ))
      or (recipient_id is null and (
        (select private.is_room_host(room_id))
        or exists (select 1 from public.rooms r where r.id = room_id
          and (r.mute_chat_in_focus = false or (r.timer_state ->> 'phase') <> 'focus'))
      ))
    )
  );

create policy "sessions_select_own_or_host" on public.sessions for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_room_host(room_id)));
