
-- ---------- Group leaderboards: creator can remove members (Dec 7) ----------
-- Everyone in a group can see every other member's scores, pasted results and game lists (shares_group, above),
-- whether or not they are friends. The person who started the group (groups.owner, "creator") can remove members.
-- A removed member can't rejoin with the same code. If the creator leaves or deletes their account, the
-- longest-standing member becomes the creator. Safe to run more than once.
create table if not exists public.group_removed (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  removed_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
alter table public.group_removed enable row level security; -- no policies: functions only
revoke all on public.group_removed from anon, authenticated;

create or replace function public.remove_group_member(gid uuid, member uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from groups where id = gid and owner = auth.uid()) then raise exception 'Only the person who started this group can remove members'; end if;
  if member = auth.uid() then raise exception 'You can''t remove yourself. Leave the group instead.'; end if;
  delete from group_members where group_id = gid and user_id = member;
  insert into group_removed (group_id, user_id) values (gid, member) on conflict do nothing;
end $$;

create or replace function public.join_group(code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from groups where invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
  if g.id is null then raise exception 'No group with that invite code'; end if;
  if exists (select 1 from group_removed where group_id = g.id and user_id = auth.uid()) then
    raise exception 'The person who started this group removed you, so you can''t rejoin it'; end if;
  insert into group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

-- Leaving keeps the group's creator: the hand-over trigger below picks the next one if the creator leaves.
create or replace function public.leave_group(gid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from group_members where group_id = gid and user_id = auth.uid();
  delete from groups g where g.id = gid and not exists (select 1 from group_members m where m.group_id = gid);
end $$;

create or replace function public.group_owner_handover() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update groups set owner = (select m.user_id from group_members m where m.group_id = old.group_id order by m.joined_at, m.user_id limit 1)
   where id = old.group_id and (owner = old.user_id or owner is null);
  return null;
end $$;
drop trigger if exists group_owner_handover on public.group_members;
create trigger group_owner_handover after delete on public.group_members for each row execute function public.group_owner_handover();
-- Groups whose creator already left get one now.
update public.groups g set owner = (select m.user_id from public.group_members m where m.group_id = g.id order by m.joined_at, m.user_id limit 1)
 where g.owner is null;

revoke execute on function public.remove_group_member(uuid, uuid), public.group_owner_handover() from public, anon;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;
grant execute on function public.join_group(text), public.leave_group(uuid) to authenticated;
