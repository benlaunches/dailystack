-- Daily Game Stack v18: "Nudge" a group to play today (Dec 19).
-- Ben: a Nudge button on a group that alerts its members to play. The site sends the nudge two ways:
--   1. the sender's own share sheet (phone) or clipboard (computer), for the group chat; no database needed;
--   2. an in-site alert: a row here, which every other member sees as a banner on their Today page until they
--      dismiss it or log a result. No texts or emails are sent (that needs a paid provider Ben would own).
-- Members can read the nudges of their own groups. One nudge per sender per group per day, sent through nudge_group.
-- Safe to run more than once. Live since Dec 19 (without the drop line, as nothing existed yet).
-- Old rows aren't deleted (the site reads only the last 30 hours); a cleanup inside the function set off
-- Supabase's confirm prompt, so if the table ever grows, add a scheduled cleanup instead.

create table if not exists public.group_nudges (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  unique (group_id, from_user, day)
);
create index if not exists group_nudges_recent on public.group_nudges (group_id, created_at desc);
alter table public.group_nudges enable row level security;
drop policy if exists "group nudges read mine" on public.group_nudges;
create policy "group nudges read mine" on public.group_nudges for select to authenticated
  using (group_id in (select public.my_group_ids()));
revoke all on public.group_nudges from anon, authenticated;
grant select on public.group_nudges to authenticated;

-- Nudge everyone else in a group. p_day is the sender's own date (time zones differ), within a day of the server's.
create or replace function public.nudge_group(gid uuid, p_day date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from group_members where group_id = gid and user_id = auth.uid()) then
    raise exception 'Join this group to nudge it'; end if;
  if p_day is null or abs(p_day - (now() at time zone 'utc')::date) > 1 then
    raise exception 'Check the date on your device and try again'; end if;
  if exists (select 1 from group_nudges where group_id = gid and from_user = auth.uid() and day = p_day) then
    raise exception 'You already nudged this group today. Try again tomorrow.'; end if;
  insert into group_nudges (group_id, from_user, day) values (gid, auth.uid(), p_day);
end $$;
revoke execute on function public.nudge_group(uuid, date) from public, anon;
grant execute on function public.nudge_group(uuid, date) to authenticated;
