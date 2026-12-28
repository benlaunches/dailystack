-- Daily Game Stack v20: Quick challenges inside a group (Dec 28).
-- Ben: a one-time challenge inside a group, for when people are together (in a car, at school). Whoever starts it
-- picks its own games (any number, up to 10), separate from the group's game list. It has its own leaderboard that
-- adds up everyone's scores on just those games, and a winner. It ends at the end of the day.
-- Ben's choices (Dec 28): anyone in the group can start one; every member can play (anyone who posts a result in a
-- challenge game shows up on its board); it ends at midnight where the starter is; the final board and winner stay
-- on the group page for another 24 hours, then it's gone.
-- Nothing here touches scores, the group's game list or any leaderboard: a challenge only names a day and a few
-- games. The site reads the members' results for those games on that day (members can already read each other's
-- scores) and ranks them in the browser, so results posted earlier that day count too (one puzzle per game a day).
-- Members can read their own groups' challenges. Changes go through the functions below. Safe to run more than once.
-- Old rows aren't deleted (the site shows only challenges that ended less than 24 hours ago); they go with their group.

create table if not exists public.group_challenges (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  name text not null check (char_length(name) between 1 and 60),
  day date not null,                -- the starter's calendar day: results for that day's puzzles count
  ends_at timestamptz not null,     -- midnight at the end of that day, in the starter's time zone
  games jsonb not null check (jsonb_typeof(games) = 'array' and jsonb_array_length(games) between 1 and 10),
  created_at timestamptz not null default now()
);
create index if not exists group_challenges_group on public.group_challenges (group_id, ends_at desc);
alter table public.group_challenges enable row level security;
drop policy if exists "group challenges read mine" on public.group_challenges;
create policy "group challenges read mine" on public.group_challenges for select to authenticated
  using (group_id in (select public.my_group_ids()));
revoke all on public.group_challenges from anon, authenticated;
grant select on public.group_challenges to authenticated;

-- Start a challenge. games = [{"game_id": "...", "name": "..."}], 1 to 10. p_day is the starter's own date and p_tz
-- their time zone (e.g. "America/New_York"); the challenge ends at midnight after p_day in that zone.
-- Up to 5 challenges a group can be running at once.
create or replace function public.start_group_challenge(gid uuid, p_name text, games jsonb, p_day date, p_tz text)
returns public.group_challenges
language plpgsql security definer set search_path = public as $$
declare c group_challenges; ends timestamptz; list jsonb := '[]'::jsonb; g jsonb; seen text[] := '{}';
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from group_members where group_id = gid and user_id = auth.uid()) then
    raise exception 'Join this group to start a challenge'; end if;
  if p_tz is null or not exists (select 1 from pg_timezone_names where name = p_tz) then
    raise exception 'Check the time zone on your device and try again'; end if;
  if p_day is null or p_day <> (now() at time zone p_tz)::date then
    raise exception 'Check the date on your device and try again'; end if;
  ends := (p_day + 1)::timestamp at time zone p_tz;
  if jsonb_typeof(coalesce(games, '[]'::jsonb)) <> 'array' then raise exception 'That list didn''t work. Please try again.'; end if;
  for g in select * from jsonb_array_elements(coalesce(games, '[]'::jsonb)) loop
    continue when jsonb_typeof(g) <> 'object' or coalesce(g->>'game_id', '') = '' or (g->>'game_id') = any(seen);
    if (g->>'game_id') !~ '^(site:[a-z0-9.-]+[^\s]*|[a-z][a-z0-9-]{1,40})$' or char_length(g->>'game_id') > 200 then
      raise exception 'One of those games didn''t work. Please pick again.'; end if;
    seen := seen || (g->>'game_id');
    list := list || jsonb_build_array(jsonb_build_object('game_id', g->>'game_id', 'name', left(nullif(trim(coalesce(g->>'name', '')), ''), 80)));
  end loop;
  if jsonb_array_length(list) = 0 then raise exception 'Pick at least one game'; end if;
  if jsonb_array_length(list) > 10 then raise exception 'A challenge can have up to 10 games'; end if;
  if (select count(*) from group_challenges where group_id = gid and ends_at > now()) >= 5 then
    raise exception 'This group already has 5 challenges going today. Try again tomorrow.'; end if;
  insert into group_challenges (group_id, created_by, name, day, ends_at, games)
  values (gid, auth.uid(), left(coalesce(nullif(trim(p_name), ''), 'Quick challenge'), 60), p_day, ends, list)
  returning * into c;
  return c;
end $$;

-- Call off a challenge: whoever started it, or the group's creator.
create or replace function public.cancel_group_challenge(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from group_challenges c where c.id = cid
    and (c.created_by = auth.uid() or exists (select 1 from groups g where g.id = c.group_id and g.owner = auth.uid()));
  if not found then raise exception 'Only the person who started this challenge, or the group''s creator, can call it off'; end if;
end $$;

revoke execute on function public.start_group_challenge(uuid, text, jsonb, date, text), public.cancel_group_challenge(uuid) from public, anon;
grant execute on function public.start_group_challenge(uuid, text, jsonb, date, text), public.cancel_group_challenge(uuid) to authenticated;

insert into public.app_migrations(name) values ('challenges-v20') on conflict do nothing;
