-- ---------- Group game lists and suggestions (Dec 15) ----------
-- Ben: the group's creator ("leader") sets which games the group plays, picking from a searchable list. Members
-- can suggest a game; the suggestion waits for the creator to approve or decline. Once a group has a list, only
-- those games count on its leaderboard, and every result in them counts, even if only one member played that day
-- (members who didn't play score 0 for it). A group with no list keeps the old rule (any game 2+ members played).
-- Everyone in the group can read the list and the suggestions. Changes go through the functions below.
-- Safe to run more than once.

create table if not exists public.group_games (
  group_id uuid not null references public.groups(id) on delete cascade,
  game_id text not null check (char_length(game_id) between 1 and 200),
  name text check (name is null or char_length(name) <= 80),
  status text not null default 'listed' check (status in ('listed', 'suggested')),
  suggested_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (group_id, game_id)
);
alter table public.group_games enable row level security;
drop policy if exists "group games read mine" on public.group_games;
create policy "group games read mine" on public.group_games for select to authenticated
  using (group_id in (select public.my_group_ids()));
revoke all on public.group_games from anon, authenticated;
grant select on public.group_games to authenticated;

-- Creator: replace the group's list. games = [{"game_id": "...", "name": "..."}], up to 40. A suggested game that is
-- picked becomes listed; suggestions not picked stay waiting.
create or replace function public.set_group_games(gid uuid, games jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare g jsonb; n int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from groups where id = gid and owner = auth.uid()) then
    raise exception 'Only the person who started this group can change its games'; end if;
  if jsonb_typeof(coalesce(games, '[]'::jsonb)) <> 'array' then raise exception 'That list didn''t work. Please try again.'; end if;
  select count(distinct x->>'game_id') into n from jsonb_array_elements(coalesce(games, '[]'::jsonb)) x where coalesce(x->>'game_id', '') <> '';
  if n > 40 then raise exception 'A group can have up to 40 games'; end if;
  delete from group_games where group_id = gid and status = 'listed'
    and game_id not in (select x->>'game_id' from jsonb_array_elements(coalesce(games, '[]'::jsonb)) x where x->>'game_id' is not null);
  for g in select * from jsonb_array_elements(coalesce(games, '[]'::jsonb)) loop
    continue when coalesce(g->>'game_id', '') = '' or char_length(g->>'game_id') > 200;
    insert into group_games (group_id, game_id, name, status)
    values (gid, g->>'game_id', left(nullif(trim(coalesce(g->>'name', '')), ''), 80), 'listed')
    on conflict (group_id, game_id) do update set status = 'listed', name = coalesce(excluded.name, group_games.name);
  end loop;
end $$;

-- Member: suggest a game for the creator to approve. The creator's own suggestion goes straight on the list.
create or replace function public.suggest_group_game(gid uuid, p_game_id text, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare mine boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from group_members where group_id = gid and user_id = auth.uid()) then
    raise exception 'Join this group to suggest games'; end if;
  if coalesce(p_game_id, '') = '' or char_length(p_game_id) > 200 then raise exception 'Pick a game to suggest'; end if;
  if exists (select 1 from group_games where group_id = gid and game_id = p_game_id and status = 'listed') then
    raise exception 'That game is already on the list'; end if;
  if exists (select 1 from group_games where group_id = gid and game_id = p_game_id) then
    raise exception 'That game has already been suggested'; end if;
  mine := exists (select 1 from groups where id = gid and owner = auth.uid());
  if not mine and (select count(*) from group_games where group_id = gid and status = 'suggested') >= 20 then
    raise exception 'There are already 20 suggestions waiting. Try again once some are answered.'; end if;
  if mine and (select count(*) from group_games where group_id = gid and status = 'listed') >= 40 then
    raise exception 'A group can have up to 40 games'; end if;
  insert into group_games (group_id, game_id, name, status, suggested_by)
  values (gid, p_game_id, left(nullif(trim(coalesce(p_name, '')), ''), 80), case when mine then 'listed' else 'suggested' end, auth.uid());
  return case when mine then 'listed' else 'suggested' end;
end $$;

-- Creator: approve (adds it to the list) or decline (removes the suggestion) a member's suggestion.
create or replace function public.review_group_game(gid uuid, p_game_id text, approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from groups where id = gid and owner = auth.uid()) then
    raise exception 'Only the person who started this group can approve games'; end if;
  if approve then
    if (select count(*) from group_games where group_id = gid and status = 'listed') >= 40 then
      raise exception 'A group can have up to 40 games'; end if;
    update group_games set status = 'listed' where group_id = gid and game_id = p_game_id and status = 'suggested';
  else
    delete from group_games where group_id = gid and game_id = p_game_id and status = 'suggested';
  end if;
end $$;

revoke execute on function public.set_group_games(uuid, jsonb), public.suggest_group_game(uuid, text, text),
  public.review_group_game(uuid, text, boolean) from public, anon;
grant execute on function public.set_group_games(uuid, jsonb), public.suggest_group_game(uuid, text, text),
  public.review_group_game(uuid, text, boolean) to authenticated;

insert into public.app_migrations(name) values ('groups-v15') on conflict do nothing;
