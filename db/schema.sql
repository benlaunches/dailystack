-- Daily Stack: Supabase schema (v8)
-- Paste this whole file into Supabase > SQL Editor > New query > Run. Safe to re-run.
--
-- Security model, in one paragraph:
-- The page only ever holds the public anon key. Every table has row level security on.
-- You can read your own rows, plus the scores, names and game lists of people who share at least one group with you
-- (the game lists power "What your friends play").
-- Nobody can read groups they are not in; joining needs the group's invite code (10 characters from a
-- 31-letter alphabet, about 50 bits, generated server-side). Scores can only be logged for today or the
-- previous day or two (time zones), and only edited or deleted within 24 hours of first logging them.
-- The shared game library (game_catalog) can be read by anyone signed in; only the learn-game function writes it.

create extension if not exists pgcrypto;

-- ---------- Tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Player' check (char_length(display_name) between 1 and 40),
  created_at timestamptz not null default now()
);

-- Dashboard tiles. Nothing game-specific lives in the database: a tile is a name, a url and a scoring rule.
create table if not exists public.user_games (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null check (char_length(game_id) <= 200),
  name text check (char_length(name) <= 60),
  url text check (url is null or (url ~* '^https?://' and char_length(url) <= 500)),
  scoring jsonb,
  color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  image text check (image is null or (image ~* '^https://' and char_length(image) <= 500)),
  archived boolean not null default false,
  position int not null default 0,
  primary key (user_id, game_id)
);
-- (for projects created from an earlier version of this file)
alter table public.user_games add column if not exists color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$');
alter table public.user_games add column if not exists archived boolean not null default false;
alter table public.user_games add column if not exists in_stack boolean not null default true;  -- daily stack vs other games (stack-v19.sql)
alter table public.user_games add column if not exists image text check (image is null or (image ~* '^https://' and char_length(image) <= 500));

-- One score per user, game and puzzle day (the user's local date). points is normalized 0-100.
-- raw is the pasted share text, shown to group members as a light anti-cheat check.
create table if not exists public.scores (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null check (char_length(game_id) <= 200),
  game_name text check (char_length(game_name) <= 60),
  puzzle_date date not null,
  raw text check (char_length(raw) <= 2000),
  detail text check (char_length(detail) <= 100),
  points int not null check (points between 0 and 100),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  unique (user_id, game_id, puzzle_date)
);
create index if not exists scores_user_date on public.scores (user_id, puzzle_date);
-- How the result was read, so friends are compared on the actual result (tries, time, strokes, share of points),
-- not on each person's own 0-100 conversion. kind = the rule type; cmp = a number where bigger is better.
alter table public.scores add column if not exists cmp double precision;
alter table public.scores add column if not exists kind text check (kind is null or char_length(kind) <= 30);
-- Game ids and rule types are plain text from the browser: keep them to safe shapes.
-- (NOT VALID: older rows are left alone; every new or changed row is checked.)
do $$ begin
  alter table public.user_games add constraint user_games_game_id_shape check (game_id ~ '^(site:[a-z0-9.-]+[^\s]*|[a-z][a-z0-9-]{1,40})$' and game_id !~* '^(constructor|prototype|__proto__|tostring|valueof|hasownproperty)$') not valid;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.scores add constraint scores_game_id_shape check (game_id ~ '^(site:[a-z0-9.-]+[^\s]*|[a-z][a-z0-9-]{1,40})$' and game_id !~* '^(constructor|prototype|__proto__|tostring|valueof|hasownproperty)$') not valid;
exception when duplicate_object then null; end $$;
-- cmp is never shown to friends, so it must stay in a sane range (a huge number would win every head-to-head).
do $$ begin
  alter table public.scores add constraint scores_cmp_range check (cmp is null or cmp between -100000 and 100000) not valid;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.scores add constraint scores_kind_shape check (kind is null or kind ~ '^(guesses|points|time|strokes|done|quordle|read:[a-z][a-z0-9-]{1,40})$') not valid;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.user_games add constraint user_games_scoring_shape check (scoring is null or (jsonb_typeof(scoring) = 'object' and scoring->>'type' in ('guesses','points','time','strokes','done'))) not valid;
exception when duplicate_object then null; end $$;

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  invite_code text unique not null,
  owner uuid references auth.users(id) on delete set null, -- the group outlives its creator's account
  created_at timestamptz not null default now()
);
alter table public.groups alter column owner drop not null;
alter table public.groups drop constraint if exists groups_owner_fkey;
alter table public.groups add constraint groups_owner_fkey foreign key (owner) references auth.users(id) on delete set null;
create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user on public.group_members (user_id);

-- Shared game library: what Daily Stack learned about a game (name, picture, how it scores), stored once per
-- address so the next person who adds the same game gets it instantly. Written only by the learn-game function
-- (service role); everyone signed in can read it. key = host without www + path, lower case (see catKey).
create table if not exists public.game_catalog (
  key text primary key check (char_length(key) between 3 and 200),
  url text not null check (url ~* '^https?://' and char_length(url) <= 500),
  name text not null check (char_length(name) between 1 and 60),
  image text check (image is null or (image ~* '^https://' and char_length(image) <= 500)),
  scoring jsonb not null check (scoring->>'type' in ('guesses','points','time','strokes','done')),
  confidence real not null default 0.5 check (confidence between 0 and 1),
  source text not null check (source in ('model','heuristic','share','votes','pick','preset')),
  reason text check (char_length(reason) <= 200),
  learned_by uuid references auth.users(id) on delete set null,
  learned_at timestamptz not null default now(),
  uses int not null default 0
);
-- Corrections from the one-tap check. A confident entry changes only when two people agree.
-- Older installs: allow the 'pick' source (a one-tap answer whose "out of how many" isn't confirmed yet).
alter table public.game_catalog drop constraint if exists game_catalog_source_check;
alter table public.game_catalog add constraint game_catalog_source_check check (source in ('model','heuristic','share','votes','pick','preset'));
create table if not exists public.game_catalog_votes (
  key text not null references public.game_catalog(key) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scoring jsonb not null,
  created_at timestamptz not null default now(),
  primary key (key, user_id)
);
-- One row per new-game lookup, for the daily limits (per person, and AI lookups for the whole site).
create table if not exists public.game_learn_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  key text not null,
  used_ai boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists game_learn_log_user on public.game_learn_log (user_id, at);
create index if not exists game_learn_log_ai on public.game_learn_log (at) where used_ai;

-- ---------- Functions ----------
-- Unguessable invite code: 10 characters, no look-alikes (no 0/O, 1/I/L).
create or replace function public.new_invite_code() returns text
language plpgsql volatile set search_path = public, extensions as $$
declare alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea := gen_random_bytes(10); out text := ''; i int;
begin
  for i in 0..9 loop out := out || substr(alphabet, (get_byte(b, i) % 31) + 1, 1); end loop;
  return out;
end $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
                                nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
                                split_part(new.email, '@', 1), 'Player'), 40))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Edits can only change the result, never who, which game or which day. Edits are timestamped.
create or replace function public.guard_score_update() returns trigger
language plpgsql as $$
begin
  new.user_id := old.user_id; new.game_id := old.game_id; new.puzzle_date := old.puzzle_date;
  new.created_at := old.created_at; new.edited_at := now();
  return new;
end $$;
drop trigger if exists scores_guard_update on public.scores;
create trigger scores_guard_update before update on public.scores
  for each row execute function public.guard_score_update();
-- New scores are stamped by the server, so nobody can fake when they logged (which drives the 24-hour edit window
-- and the "logged late" flag).
create or replace function public.stamp_score_insert() returns trigger
language plpgsql as $$
begin
  new.created_at := now(); new.edited_at := null;
  return new;
end $$;
drop trigger if exists scores_stamp_insert on public.scores;
create trigger scores_stamp_insert before insert on public.scores
  for each row execute function public.stamp_score_insert();

-- Official scores only: a result counts on the leaderboard only when it was pasted from the game, and for the
-- games whose puzzle number follows the calendar, only when it is that day's puzzle. Wordle's grid must also match
-- its score. The browser can't set this: it is worked out here every time a score is saved or changed.
-- (Day 0: Wordle #1,000 was 2024-03-15, Connections #500 was 2024-10-23, Strands #300 was 2024-12-28.)
alter table public.scores add column if not exists official boolean;  -- null only for rows saved before this check (filled in below)
create or replace function public.verify_score() returns trigger
language plpgsql as $$
declare t text := coalesce(new.raw, ''); m text[]; d date; rows text[]; x boolean;
begin
  new.official := false;
  -- A pasted result looks like a game's share text: a puzzle number, a link or emoji. "1/6", "x" or "3 under" don't.
  if new.detail = 'played' or char_length(btrim(t)) < 8
     or t !~ '(#\s*\d|No\.\s*\d|https?://|[\u2600-\u27BF\u2B00-\u2BFF\U0001F000-\U0001FAFF])' then return new; end if;
  -- The browser's comparison number can't be pushed past the best possible result.
  if new.kind = 'points' then new.cmp := least(greatest(new.cmp, 0), 1);
  elsif new.kind in ('guesses', 'quordle', 'time') then new.cmp := least(new.cmp, case new.kind when 'quordle' then -4 when 'time' then -1 else -1 end);
  elsif new.kind = 'strokes' then new.cmp := least(new.cmp, 20);
  elsif new.kind like 'read:%' then new.cmp := least(greatest(new.cmp, 0), 100);
  end if;
  d := case new.game_id when 'wordle' then date '2021-06-19' when 'connections' then date '2023-06-11' when 'strands' then date '2024-03-03' end;
  if d is not null then
    m := regexp_match(t, case new.game_id when 'wordle' then 'Wordle\s+(\d[\d,.]{0,8})' when 'connections' then 'Puzzle\s*#\s*(\d[\d,.]{0,8})' else 'Strands\s*#\s*(\d[\d,.]{0,8})' end, 'i');
    if m is null or regexp_replace(m[1], '\D', '', 'g')::bigint <> (new.puzzle_date - d) then return new; end if;
  end if;
  if new.game_id = 'wordle' then
    m := regexp_match(t, 'Wordle\s+[\d,.]+\s+([1-6X])/6', 'i');
    select array_agg(l) into rows from regexp_split_to_table(t, '\n') l where btrim(l, E' \r\t') ~ '^([⬛⬜🟨🟩🟦🟧]️?){5}$';
    if m is null or rows is null then return new; end if;
    begin
      x := upper(m[1]) = 'X';
      if array_length(rows, 1) <> (case when x then 6 else m[1]::int end)
         or (btrim(rows[array_length(rows, 1)], E' \r\t') ~ '^([🟩🟧]️?){5}$') = x then return new; end if;
      new.cmp := -(case when x then 99 else m[1]::int end); new.kind := 'guesses';
    end;
  end if;
  new.official := true;
  return new;
end $$;
-- Named so it runs after the stamp and guard triggers above (Postgres runs them in name order).
drop trigger if exists scores_verify on public.scores;
create trigger scores_verify before insert or update on public.scores
  for each row execute function public.verify_score();
-- Scores saved before this check: run it on them once, without marking them as edited.
do $$ begin
  if exists (select 1 from public.scores where official is null) then
    alter table public.scores disable trigger scores_guard_update;
    update public.scores set raw = raw where official is null;
    alter table public.scores enable trigger scores_guard_update;
  end if;
end $$;

-- Used by row level security. security definer so the policies don't recurse.
-- Friends: people you add directly with your friend link, outside any group. Stored both ways (a row for each side).
-- Friends see each other's scores, pasted results and game lists, just like group members.
alter table public.profiles add column if not exists friend_code text unique;
create table if not exists public.friendships (
  user_id uuid not null references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);
create index if not exists friendships_friend on public.friendships (friend_id);

create or replace function public.my_group_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select group_id from group_members where user_id = auth.uid();
$$;
create or replace function public.shares_group(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members a join group_members b on a.group_id = b.group_id
                 where a.user_id = auth.uid() and b.user_id = other)
      or exists (select 1 from friendships f where f.user_id = auth.uid() and f.friend_id = other);
$$;
-- Your friend link's code (made the first time you ask for it).
create or replace function public.my_friend_code() returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select friend_code into c from profiles where id = auth.uid();
  if c is null then
    loop
      c := public.new_invite_code();
      exit when not exists (select 1 from profiles where friend_code = c) and not exists (select 1 from groups where invite_code = c);
    end loop;
    update profiles set friend_code = c where id = auth.uid();
  end if;
  return c;
end $$;
-- Who a friend link belongs to (shown before you accept).
create or replace function public.friend_preview(code text)
returns table (name text)
language sql stable security definer set search_path = public as $$
  select display_name from profiles where friend_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
$$;
create or replace function public.add_friend(code text) returns table (id uuid, name text)
language plpgsql security definer set search_path = public as $$
declare o profiles;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into o from profiles p where p.friend_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
  if o.id is null then raise exception 'That friend link is not valid any more'; end if;
  if o.id = auth.uid() then raise exception 'That''s your own friend link. Send it to a friend instead.'; end if;
  if (select count(*) from friendships where user_id = auth.uid()) >= 200 then raise exception 'You can have up to 200 friends'; end if;
  insert into friendships (user_id, friend_id) values (auth.uid(), o.id), (o.id, auth.uid()) on conflict do nothing;
  return query select o.id, o.display_name;
end $$;
create or replace function public.remove_friend(other uuid) returns void
language sql security definer set search_path = public as $$
  delete from friendships where (user_id = auth.uid() and friend_id = other) or (user_id = other and friend_id = auth.uid());
$$;

create or replace function public.create_group(gname text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if (select count(*) from groups gr join group_members gm on gm.group_id = gr.id and gm.user_id = auth.uid() where gr.owner = auth.uid()) >= 20 then raise exception 'You can own up to 20 groups'; end if;
  insert into groups (name, owner, invite_code)
  values (left(coalesce(nullif(trim(gname), ''), 'My group'), 60), auth.uid(), new_invite_code())
  returning * into g;
  insert into group_members (group_id, user_id) values (g.id, auth.uid());
  return g;
end $$;

create or replace function public.join_group(code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from groups where invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
  if g.id is null then raise exception 'No group with that invite code'; end if;
  insert into group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

-- What a signed-out visitor sees on an invite link: group name, inviter's name, member count. Needs the code.
create or replace function public.group_preview(code text)
returns table (name text, owner_name text, members int)
language sql stable security definer set search_path = public as $$
  select g.name, p.display_name, (select count(*)::int from group_members m where m.group_id = g.id)
  from groups g left join profiles p on p.id = g.owner
  where g.invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
$$;

-- Leaving: you drop off that group's leaderboard and its members stop seeing your scores
-- (unless you share another group). Your scores are kept. An empty group is deleted.
create or replace function public.leave_group(gid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from group_members where group_id = gid and user_id = auth.uid();
  update groups set owner = null where id = gid and owner = auth.uid(); -- no longer shown as the inviter
  delete from groups g where g.id = gid and not exists (select 1 from group_members m where m.group_id = gid);
end $$;

-- Privacy: wipe your scores, tiles and memberships but keep the account.
create or replace function public.delete_my_data() returns void
language plpgsql security definer set search_path = public as $$
declare gids uuid[];
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select array_agg(group_id) into gids from group_members where user_id = auth.uid();
  delete from scores where user_id = auth.uid();
  delete from user_games where user_id = auth.uid();
  delete from group_members where user_id = auth.uid();
  delete from friendships where user_id = auth.uid() or friend_id = auth.uid();
  delete from game_catalog_votes where user_id = auth.uid();
  delete from game_learn_log where user_id = auth.uid();
  update game_catalog set learned_by = null where learned_by = auth.uid(); -- the game stays in the shared library
  delete from groups g where g.id = any(coalesce(gids, '{}')) and not exists (select 1 from group_members m where m.group_id = g.id);
end $$;

-- Privacy: delete the account itself. Everything of yours goes with it (on delete cascade);
-- groups you created stay for the other members.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform public.delete_my_data();
  delete from auth.users where id = auth.uid();
end $$;

-- ---------- Row level security ----------
alter table public.profiles enable row level security;
alter table public.user_games enable row level security;
alter table public.scores enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.game_catalog enable row level security;
alter table public.friendships enable row level security;
alter table public.game_catalog_votes enable row level security; -- no policies: function only
alter table public.game_learn_log enable row level security;     -- no policies: function only

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_group(id));
drop policy if exists "profiles update self" on public.profiles;
create policy "profiles update self" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "games own" on public.user_games;
create policy "games own" on public.user_games for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Friends can see each other's game lists (read only), for "What your friends play" and recommendations.
drop policy if exists "games read group" on public.user_games;
create policy "games read group" on public.user_games for select to authenticated
  using (public.shares_group(user_id));

drop policy if exists "catalog read" on public.game_catalog;
create policy "catalog read" on public.game_catalog for select to authenticated using (true);
-- Readers see the game, not who taught it.
revoke all on public.game_catalog, public.game_catalog_votes, public.game_learn_log from anon, authenticated;
grant select (key, url, name, image, scoring, confidence, source, reason, uses) on public.game_catalog to authenticated;

drop policy if exists "scores read" on public.scores;
create policy "scores read" on public.scores for select to authenticated
  using (user_id = auth.uid() or public.shares_group(user_id));
drop policy if exists "scores insert own" on public.scores;
create policy "scores insert own" on public.scores for insert to authenticated
  with check (user_id = auth.uid() and puzzle_date between current_date - 2 and current_date + 1);
drop policy if exists "scores update own" on public.scores;
create policy "scores update own" on public.scores for update to authenticated
  using (user_id = auth.uid() and created_at > now() - interval '24 hours')
  with check (user_id = auth.uid());
drop policy if exists "scores delete own" on public.scores;
create policy "scores delete own" on public.scores for delete to authenticated
  using (user_id = auth.uid() and created_at > now() - interval '24 hours');

drop policy if exists "groups read mine" on public.groups;
create policy "groups read mine" on public.groups for select to authenticated
  using (id in (select public.my_group_ids()));
drop policy if exists "groups rename own" on public.groups;

drop policy if exists "friends read mine" on public.friendships;
create policy "friends read mine" on public.friendships for select to authenticated using (user_id = auth.uid());
drop policy if exists "members read my groups" on public.group_members;
create policy "members read my groups" on public.group_members for select to authenticated
  using (group_id in (select public.my_group_ids()));

-- ---------- Function permissions ----------
revoke execute on function public.create_group(text), public.join_group(text), public.leave_group(uuid),
  public.group_preview(text), public.my_group_ids(), public.shares_group(uuid), public.new_invite_code(),
  public.delete_my_data(), public.delete_my_account(),
  public.my_friend_code(), public.friend_preview(text), public.add_friend(text), public.remove_friend(uuid)
  from public, anon;
grant execute on function public.create_group(text), public.join_group(text), public.leave_group(uuid),
  public.group_preview(text), public.my_group_ids(), public.shares_group(uuid),
  public.delete_my_data(), public.delete_my_account(),
  public.my_friend_code(), public.friend_preview(text), public.add_friend(text), public.remove_friend(uuid) to authenticated;
grant execute on function public.group_preview(text), public.friend_preview(text) to anon;

-- Daily Stack: table permissions.
-- Newer Supabase projects don't give the site access to new tables automatically, so this grants exactly what it needs.
-- Row Level Security (in schema.sql) still decides WHICH rows each person can see or change. Safe to run more than once.
grant usage on schema public to anon, authenticated, service_role;

grant select, update                 on public.profiles      to authenticated;
grant select, insert, update, delete on public.user_games    to authenticated;
grant select, insert, update, delete on public.scores        to authenticated;
grant select                         on public.groups        to authenticated;
grant select                         on public.group_members to authenticated;
grant select                         on public.friendships   to authenticated;
grant select (key, url, name, image, scoring, confidence, source, reason, uses) on public.game_catalog to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- The two server functions (learn-game, site-info) use the server role.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;


-- ---------- Featured ad clicks (for charging a sponsor per click) ----------
-- One row per person, per sponsor, per kind, per day: clicking ten times in a day still counts once.
-- kind 'try' = "Try this game" (goes to the sponsor's site), 'add' = "Add to my games".
-- Signed-in people are counted by account. Signed-out visitors are counted by a random id kept in their browser,
-- which someone could reset, so the report shows signed-in clicks separately. Safe to run more than once.
create table if not exists public.ad_clicks (
  sponsor    text not null check (char_length(sponsor) between 3 and 100),
  kind       text not null check (kind in ('try','add')),
  visitor    text not null check (char_length(visitor) between 6 and 80),
  user_id    uuid references auth.users(id) on delete set null,
  day        date not null default ((now() at time zone 'America/New_York')::date),
  created_at timestamptz not null default now(),
  primary key (sponsor, kind, visitor, day)
);
alter table public.ad_clicks enable row level security;   -- no policies: nobody reads or writes it from the site directly

create or replace function public.log_ad_click(p_sponsor text, p_kind text, p_visitor text)
returns void language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if p_kind not in ('try','add') or p_sponsor !~ '^[a-z0-9.-]{3,100}$' then return; end if;
  v := case when auth.uid() is not null then 'u:' || auth.uid()::text
            when p_visitor ~ '^[A-Za-z0-9_-]{8,64}$' then 'a:' || p_visitor
            else null end;
  if v is null then return; end if;
  insert into public.ad_clicks(sponsor, kind, visitor, user_id) values (lower(p_sponsor), p_kind, v, auth.uid())
  on conflict do nothing;
end $$;
revoke execute on function public.log_ad_click(text, text, text) from public;
grant execute on function public.log_ad_click(text, text, text) to anon, authenticated;

-- Totals for you. In Supabase > SQL Editor run:  select * from ad_click_totals;   (or ad_click_daily for day by day)
create or replace view public.ad_click_totals as
  select sponsor,
         count(*) filter (where kind = 'try')                           as try_clicks,
         count(*) filter (where kind = 'try' and user_id is not null)   as try_clicks_signed_in,
         count(distinct visitor) filter (where kind = 'try')            as people_who_clicked_try,
         count(*) filter (where kind = 'add')                           as added_to_games,
         min(day) as first_day, max(day) as last_day
  from public.ad_clicks group by sponsor order by sponsor;
create or replace view public.ad_click_daily as
  select sponsor, day,
         count(*) filter (where kind = 'try')                         as try_clicks,
         count(*) filter (where kind = 'try' and user_id is not null) as try_clicks_signed_in,
         count(*) filter (where kind = 'add')                         as added_to_games
  from public.ad_clicks group by sponsor, day order by day desc, sponsor;
revoke all on public.ad_clicks, public.ad_click_totals, public.ad_click_daily from anon, authenticated;

-- ---------- Scoring update (Dec 5): re-score results saved under the old 0-100 scale, once ----------
-- New scale: tries = even steps (Wordle 5/6 = 33, 6/6 = 17); Connections 0/1/2/3 mistakes = 100/75/50/25, 5 a group
-- when not solved; Strands 100 minus 20 a hint (min 20); time = target ÷ your time; golf even par = 50, 15 a stroke.
-- Head-to-head leaderboard points don't change: they compare the results themselves, not this number.
create table if not exists public.app_migrations (name text primary key, ran_at timestamptz not null default now());
alter table public.app_migrations enable row level security;
revoke all on public.app_migrations from anon, authenticated;
do $$
declare done_now int;
begin
  insert into public.app_migrations(name) values ('scoring-v2') on conflict do nothing;
  get diagnostics done_now = row_count;
  if done_now = 0 then return; end if;
  alter table public.scores disable trigger scores_guard_update;
  -- tries: "5/6" -> (6 + 1 - 5) / 6 * 100; "X/6" stays 0
  update public.scores s set points = round(100.0 * (m[2]::int + 1 - m[1]::int) / m[2]::int)
    from (select id, regexp_match(detail, '^([0-9]+)/([0-9]+)$') m from public.scores) x
    where s.id = x.id and x.m is not null and x.m[2]::int between 1 and 99 and x.m[1]::int between 1 and x.m[2]::int
      and (s.kind = 'guesses' or (s.kind is null and s.game_id in ('wordle','worldle','nerdle','costcodle','pinpoint')));
  -- Connections
  update public.scores set points = case
      when detail ~ '^[0-3] mistakes?$' then (array[100,75,50,25])[split_part(detail,' ',1)::int + 1]
      when detail ~ '^[0-4]/4 groups$' then split_part(detail,'/',1)::int * 5
      else points end
    where game_id = 'connections';
  -- Strands
  update public.scores set points = greatest(20, least(100, 100 - 20 * split_part(detail,' ',1)::int))
    where game_id = 'strands' and detail ~ '^[0-9]+ hints?$';
  -- Only rows saved before the new scale went live (Dec 5, 04:56 UTC), so a late run never converts a score twice.
  -- time: old score -> how many times the target it took -> new score
  update public.scores set points = greatest(1, least(100, round(100.0 / (1 + 9 * (100 - points) / 80.0))))
    where kind = 'time' and points < 100 and coalesce(edited_at, created_at) < timestamptz '2026-12-05 04:56:00+00';
  -- golf: old = 70 - 10 x strokes over par, new = 50 - 15 x strokes over par
  update public.scores set points = greatest(0, least(100, round(1.5 * points - 55)))
    where kind = 'strokes' and points between 1 and 99 and coalesce(edited_at, created_at) < timestamptz '2026-12-05 04:56:00+00';
  alter table public.scores enable trigger scores_guard_update;
end $$;

-- ---------- Scores that learn from everyone (Dec 5) ----------
-- A game's fixed rule (formula_points) is a starting guess. Once at least 10 other players have official results for
-- the same game in the last 30 days, the score is blended with how your result ranks against theirs:
--   rank score = 100 x (results you beat + half the ties) / all their results   (the middle result = 50)
--   weight     = other results / 50, up to 1   (so with 50+ results the score is purely how you rank)
-- Misses (0) stay 0. Only official, pasted results count, and only one per person per day, so it can't be padded.
-- It's worked out when a score is saved, so the more people play, the better each game's scale gets.
alter table public.scores add column if not exists formula_points int;
alter table public.scores add column if not exists curve_n int;
alter table public.scores add column if not exists curve_pct int;
create index if not exists scores_game_date on public.scores (game_id, puzzle_date);
create or replace function public.curve_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; beat int; tie int; w numeric; pct int;
begin
  -- A change that didn't touch the score (for example re-checking it) keeps the original rule score.
  if tg_op = 'UPDATE' and new.points = old.points and old.formula_points is not null then new.formula_points := old.formula_points;
  else new.formula_points := new.points; end if;
  new.points := new.formula_points; new.curve_n := null; new.curve_pct := null;
  if not coalesce(new.official, false) or new.cmp is null or new.points <= 0 then return new; end if;
  select count(*), count(*) filter (where s.cmp < new.cmp), count(*) filter (where s.cmp = new.cmp)
    into n, beat, tie
    from public.scores s
    where s.game_id = new.game_id and s.official and s.cmp is not null and s.user_id <> new.user_id
      and s.puzzle_date between new.puzzle_date - 30 and new.puzzle_date
      and coalesce(s.kind, '') = coalesce(new.kind, '');
  if n < 10 then return new; end if;
  pct := round(100.0 * (beat + 0.5 * tie) / n);
  w := least(1, n / 50.0);
  new.curve_n := n; new.curve_pct := pct;
  new.points := greatest(0, least(100, round((1 - w) * new.formula_points + w * pct)));
  return new;
end $$;
revoke execute on function public.curve_score() from public, anon, authenticated;
-- Named to run after scores_verify (Postgres runs triggers in name order), so it only curves official results.
drop trigger if exists scores_zcurve on public.scores;
create trigger scores_zcurve before insert or update on public.scores
  for each row execute function public.curve_score();

-- ---------- Global leaderboard, launch (Dec 8) ----------
-- Everyone on Daily Game Stack on one board, scored exactly like the Friends board.
-- Safe to run more than once. Replaces global_leaderboard() (average score) with global_board().
--
-- Scoring (same as Friends and Groups):
--   * Total points out of the counted games. Each counted game is worth up to 100; your total is the sum of your
--     0-100 scores on them. Everyone has the same maximum (100 x counted games), so a counted game you skip scores 0.
--   * A game counts on a day when 2 or more players posted an official result for that day's puzzle.
--   * Like "only games at least half of you play" on All friends: only popular games count. A game is popular when
--     at least half of this month's active players posted an official result for it in the last 30 days, with a
--     floor of 3 players and a cap of 10, so the board works with a handful of players and stays fair as it grows.
--   * Only official results (pasted from the game). "Just played" results don't count.
--   * Highest total first; ties go to most wins (puzzles where you beat everyone else who played); ties after that
--     share a rank.
-- Privacy: display names only (email-like names show as "Player XXXX"); hidden players (show_on_global = false)
-- still make a game count but aren't listed. Only signed-in people can call it.

alter table public.profiles add column if not exists show_on_global boolean not null default true;
create index if not exists scores_official_date on public.scores (puzzle_date, game_id) where official;

-- The name the global board shows for someone.
create or replace function public.global_board_name(p_id uuid, p_name text, p_email text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_name is null or btrim(p_name) = '' or p_name like '%@%'
      or lower(btrim(p_name)) = lower(split_part(coalesce(p_email, ''), '@', 1))
      or lower(btrim(p_name)) = 'player'
    then 'Player ' || upper(substr(md5(p_id::text), 1, 4))
    else btrim(p_name) end;
$$;
revoke execute on function public.global_board_name(uuid, text, text) from public, anon, authenticated;

drop function if exists public.global_leaderboard(int, int);

drop function if exists public.global_board(int, int);
drop function if exists public.global_board(int, int, date);
create or replace function public.global_board(p_days int default 7, p_limit int default 50, p_today date default null,
  p_game text default null)
returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  d int := case when p_days <= 1 then 1 when p_days >= 30 then 30 else 7 end;
  lim int := greatest(1, least(coalesce(p_limit, 50), 100));
  g text := nullif(btrim(coalesce(p_game, '')), '');   -- null = Total, else one game's leaders
  active int; need_game int; out jsonb;
  -- The player's own calendar day (puzzle days are local), kept within a day of the server's.
  today date := least(greatest(coalesce(p_today, current_date), current_date - 1), current_date + 1);
begin
  if auth.uid() is null then raise exception 'Sign in to see the global leaderboard'; end if;
  select count(distinct user_id) into active from scores
    where official and coalesce(detail, '') <> 'played' and puzzle_date between today - 29 and today;
  need_game := least(10, greatest(3, ceil(active / 2.0)::int));
  with res as (           -- official, scored results in the last 30 days
    select s.user_id, s.game_id, s.game_name, s.puzzle_date, s.points, s.kind, s.cmp from scores s
    where s.official and coalesce(s.detail, '') <> 'played' and coalesce(s.kind, '') <> 'done'
      and s.puzzle_date between today - 29 and today
  ), popular as (         -- Total: popular games only. One game: just that game, once 2+ players have it.
    select r.game_id, count(distinct r.user_id)::int players, max(r.game_name) gname from res r
    where g is null or r.game_id = g
    group by r.game_id having count(distinct r.user_id) >= case when g is null then need_game else 2 end
  ), slot as (            -- counted game-days in the period: popular game, 2+ players that day
    select r.game_id, r.puzzle_date from res r join popular p using (game_id)
    where r.puzzle_date between today - (d - 1) and today
    group by r.game_id, r.puzzle_date having count(*) >= 2
  ), ent as (
    select r.*, not exists (
      select 1 from res y where y.game_id = r.game_id and y.puzzle_date = r.puzzle_date and y.user_id <> r.user_id
        and not (r.kind is not null and y.kind is not null and r.kind <> y.kind)
        and (case when r.kind is not null and y.kind is not null and r.cmp is not null and y.cmp is not null
                  then y.cmp >= r.cmp else y.points >= r.points end)) won
    from res r join slot s using (game_id, puzzle_date)
  ), per as (
    select e.user_id, sum(e.points)::int tot, count(*)::int n, count(*) filter (where e.won)::int wins
    from ent e group by e.user_id
  ), ranked as (
    select (rank() over (order by p.tot desc, p.wins desc))::int rk,
           public.global_board_name(p.user_id, pr.display_name, u.email) nm,
           p.tot, p.n, p.wins, p.user_id = auth.uid() me
    from per p join profiles pr on pr.id = p.user_id left join auth.users u on u.id = p.user_id
    where pr.show_on_global
  ), shown as (
    select x.*, row_number() over (order by x.rk, x.nm) pos from ranked x
  ), menu as (            -- the game picker: every game 2+ players posted this month, most players first
    select r.game_id, max(r.game_name) gname, count(distinct r.user_id)::int players from res r
    group by r.game_id having count(distinct r.user_id) >= 2
    order by players desc, r.game_id limit 40
  )
  select jsonb_build_object(
    'days', d, 'active', active, 'need_game', need_game, 'game', g,
    'counted', (select count(*) from slot),
    'ranked', (select count(*) from ranked),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rk, 'name', nm, 'total', tot, 'played', n,
                'wins', wins, 'me', me) order by pos) from shown where pos <= lim or me), '[]'::jsonb),
    'games', coalesce((select jsonb_agg(jsonb_build_object('game_id', p.game_id, 'name', p.gname, 'players', p.players,
                'days', (select count(*) from slot s where s.game_id = p.game_id)) order by p.players desc, p.game_id)
              from popular p), '[]'::jsonb),
    'menu', coalesce((select jsonb_agg(jsonb_build_object('game_id', m.game_id, 'name', m.gname, 'players', m.players)
              order by m.players desc, m.game_id) from menu m), '[]'::jsonb),
    'hidden_me', coalesce((select not show_on_global from profiles where id = auth.uid()), false)
  ) into out;
  return out;
end $$;

-- Hide or show yourself on the global board. Returns the new setting.
create or replace function public.set_global_visibility(p_show boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  update profiles set show_on_global = coalesce(p_show, true) where id = auth.uid();
  return coalesce(p_show, true);
end $$;

revoke execute on function public.global_board(int, int, date, text), public.set_global_visibility(boolean) from public, anon;
grant execute on function public.global_board(int, int, date, text), public.set_global_visibility(boolean) to authenticated;

-- ---------- Scoring that keeps learning (v8, Dec 7) ----------
-- Safe to run more than once. Part of schema.sql; also kept on its own as db/scoring-v8.sql.
--
-- 1. Re-scoring your own results from their unchanged pasted text (rescore_result). The site re-reads each player's
--    recent results on every visit with its newest reading rules, so better reading fixes old results too.
-- 2. Day difficulty: once 5+ other players have that day's puzzle, the score also counts how you did against them.
-- 3. A nightly re-score of the last few days, so early players of a hard day are judged against everyone who played it.
-- 4. A nightly audit of every game (game_audit, game_health): results the site can't read, scales that look wrong.
-- 5. The shared library remembers each game's result formats (to set up look-alike games) and how many results it
--    learned from.

-- 1. Re-scoring ------------------------------------------------------------------------------------------------
-- Edits by the site's own re-scoring keep the original time, so a result isn't marked as edited.
create or replace function public.guard_score_update() returns trigger
language plpgsql as $$
begin
  new.user_id := old.user_id; new.game_id := old.game_id; new.puzzle_date := old.puzzle_date;
  new.created_at := old.created_at;
  new.edited_at := case when coalesce(current_setting('dgs.rescore', true), '') = 'on' then old.edited_at else now() end;
  return new;
end $$;

-- Re-score one of your own results. Only with exactly the same pasted text, only in the last 31 days, and after the
-- usual 24-hour edit window only for a result that was saved as "played" because it couldn't be read yet (so a
-- settled result can't be changed later). The usual checks still run (official, day difficulty).
create or replace function public.rescore_result(p_game text, p_date date, p_raw text, p_points int, p_detail text, p_cmp double precision, p_kind text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  perform set_config('dgs.rescore', 'on', true);
  update public.scores s set points = greatest(0, least(100, p_points)), detail = left(p_detail, 100), cmp = p_cmp, kind = p_kind
   where s.user_id = auth.uid() and s.game_id = p_game and s.puzzle_date = p_date and s.raw = p_raw
     and s.puzzle_date >= current_date - 31
     and (s.created_at > now() - interval '24 hours' or s.detail = 'played');
  get diagnostics n = row_count;
  perform set_config('dgs.rescore', '', true);
  return n > 0;
end $$;
revoke execute on function public.rescore_result(text, date, text, int, text, double precision, text) from public, anon;
grant execute on function public.rescore_result(text, date, text, int, text, double precision, text) to authenticated;

-- 2. Day difficulty --------------------------------------------------------------------------------------------
-- As before: once 10+ other players have official results for the game in the last 30 days, the score blends the
-- game's rule with how you rank against them (pure rank at 50+). New: when 5+ others played the same day's puzzle,
-- the rank also leans on that day (fully at 20+), so a hard day's 5/6 isn't treated like an easy day's.
create or replace function public.curve_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; beat int; tie int; nd int; dbeat int; dtie int; w numeric; wd numeric; pct numeric;
begin
  if tg_op = 'UPDATE' and new.points = old.points and old.formula_points is not null then new.formula_points := old.formula_points;
  else new.formula_points := new.points; end if;
  new.points := new.formula_points; new.curve_n := null; new.curve_pct := null;
  if not coalesce(new.official, false) or new.cmp is null or new.points <= 0 then return new; end if;
  select count(*), count(*) filter (where s.cmp < new.cmp), count(*) filter (where s.cmp = new.cmp),
         count(*) filter (where s.puzzle_date = new.puzzle_date),
         count(*) filter (where s.puzzle_date = new.puzzle_date and s.cmp < new.cmp),
         count(*) filter (where s.puzzle_date = new.puzzle_date and s.cmp = new.cmp)
    into n, beat, tie, nd, dbeat, dtie
    from public.scores s
    where s.game_id = new.game_id and s.official and s.cmp is not null and s.user_id <> new.user_id
      and s.puzzle_date between new.puzzle_date - 30 and new.puzzle_date
      and coalesce(s.kind, '') = coalesce(new.kind, '');
  if n < 10 then return new; end if;
  pct := 100.0 * (beat + 0.5 * tie) / n;
  if nd >= 5 then wd := least(1, nd / 20.0); pct := (1 - wd) * pct + wd * (100.0 * (dbeat + 0.5 * dtie) / nd); end if;
  w := least(1, n / 50.0);
  new.curve_n := n; new.curve_pct := round(pct);
  new.points := greatest(1, least(100, round((1 - w) * new.formula_points + w * pct)));
  return new;
end $$;
revoke execute on function public.curve_score() from public, anon, authenticated;

-- 3. Nightly re-score of the last 3 days (official results only; keeps edit times).
create or replace function public.recurve_recent() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('dgs.rescore', 'on', true);
  update public.scores set points = coalesce(formula_points, points)
   where official and cmp is not null and puzzle_date >= current_date - 3;
  get diagnostics n = row_count;
  perform set_config('dgs.rescore', '', true);
  return n;
end $$;
revoke execute on function public.recurve_recent() from public, anon, authenticated;

-- 4. Game audit -------------------------------------------------------------------------------------------------
-- Each night every game with results in the last 30 days is checked. Problems land in game_audit (newest run kept
-- with the history); game_health is the one-line-per-game summary. Read them in Supabase > SQL Editor:
--   select * from game_health;            -- every game, worst first
--   select * from game_audit where run_at > now() - interval '1 day';
create table if not exists public.game_audit (
  id bigint generated always as identity primary key,
  run_at timestamptz not null default now(),
  game_id text not null,
  issue text not null,
  detail text,
  n int
);
create index if not exists game_audit_run on public.game_audit (run_at desc);
alter table public.game_audit enable row level security;  -- no policies: owner only (SQL Editor)
revoke all on public.game_audit from anon, authenticated;

-- A pasted result looks like a game's share text (same test as the site's isTyped).
create or replace function public.looks_pasted(t text) returns boolean language sql immutable as $$
  select char_length(btrim(coalesce(t, ''))) >= 8 and coalesce(t, '') ~ '(#\s*\d|No\.\s*\d|https?://|[☀-➿⬀-⯿\U0001F000-\U0001FAFF])'
$$;

create or replace view public.game_health with (security_invoker = true) as
with r as (
  select s.*, public.looks_pasted(s.raw) pasted from public.scores s where s.puzzle_date >= current_date - 30
), g as (
  select game_id,
    count(distinct user_id) players, count(*) results,
    count(*) filter (where pasted) pasted,
    count(*) filter (where pasted and detail = 'played') unread,
    count(*) filter (where official) official,
    round(avg(formula_points) filter (where official and detail <> 'played')) avg_score,
    count(*) filter (where official and formula_points >= 100) at_100,
    count(*) filter (where official and formula_points <= 0) at_0,
    count(distinct formula_points) filter (where official) distinct_scores,
    count(*) filter (where detail ~ '^\d+(\.\d+)?/\d+$' and split_part(detail, '/', 1)::numeric > split_part(detail, '/', 2)::numeric) over_max
  from r group by game_id
)
select g.*, round(100.0 * g.unread / nullif(g.pasted, 0)) unread_pct,
  c.scoring catalog_rule, c.confidence catalog_confidence, c.source catalog_source,
  (select string_agg(a.issue, ', ' order by a.issue) from public.game_audit a where a.game_id = g.game_id and a.run_at > now() - interval '26 hours') issues
from g left join public.game_catalog c on 'site:' || c.key = g.game_id
order by (select count(*) from public.game_audit a where a.game_id = g.game_id and a.run_at > now() - interval '26 hours') desc, g.results desc;
revoke all on public.game_health from anon, authenticated;

create or replace function public.run_game_audit() returns int
language plpgsql security definer set search_path = public as $$
declare h record; k int := 0; t timestamptz := now();
begin
  for h in select * from public.game_health loop
    -- Pasted results we couldn't read (saved as played). Spelling Bee and Letter Boxed are "played" by design.
    if h.unread > 0 and h.game_id not in ('spellingbee', 'letterboxed') and coalesce(h.catalog_rule->>'type', '') <> 'done'
       and (h.unread >= 3 or h.unread * 5 >= h.pasted) then
      insert into public.game_audit(run_at, game_id, issue, detail, n) values (t, h.game_id, 'unread', h.unread || ' of ' || h.pasted || ' pasted results could not be read', h.unread); k := k + 1; end if;
    if h.over_max > 0 then
      insert into public.game_audit(run_at, game_id, issue, detail, n) values (t, h.game_id, 'over_max', h.over_max || ' results scored above the maximum: the maximum is too low', h.over_max); k := k + 1; end if;
    if h.official >= 5 and h.at_100 * 10 >= h.official * 4 then
      insert into public.game_audit(run_at, game_id, issue, detail, n) values (t, h.game_id, 'too_generous', h.at_100 || ' of ' || h.official || ' results score 100', h.at_100); k := k + 1; end if;
    if h.official >= 5 and h.at_0 * 10 >= h.official * 6 then
      insert into public.game_audit(run_at, game_id, issue, detail, n) values (t, h.game_id, 'too_harsh', h.at_0 || ' of ' || h.official || ' results score 0', h.at_0); k := k + 1; end if;
    if h.official >= 6 and h.distinct_scores = 1 then
      insert into public.game_audit(run_at, game_id, issue, detail, n) values (t, h.game_id, 'no_spread', 'every result gets the same score', h.official); k := k + 1; end if;
    if h.official >= 10 and (h.avg_score < 20 or h.avg_score > 85) then
      insert into public.game_audit(run_at, game_id, issue, detail, n) values (t, h.game_id, 'scale_off', 'average score is ' || h.avg_score || ' (a fair scale averages about 40 to 70)', h.avg_score); k := k + 1; end if;
    if h.catalog_confidence is not null and h.catalog_confidence < 0.7 and h.pasted > 0 then
      insert into public.game_audit(run_at, game_id, issue, detail, n) values (t, h.game_id, 'library_unsure', 'the library is still guessing how it scores (' || coalesce(h.catalog_rule->>'type', '?') || ')', h.pasted); k := k + 1; end if;
  end loop;
  insert into public.game_audit(run_at, game_id, issue, detail, n) values (t, '*', 'audit_ran', 'checked ' || (select count(*) from public.game_health) || ' games', k);
  delete from public.game_audit where run_at < now() - interval '90 days';
  return k;
end $$;
revoke execute on function public.run_game_audit() from public, anon, authenticated;

-- Every night at 09:00 UTC (4 AM Eastern): re-score the last 3 days against everyone, then audit every game.
-- Needs the pg_cron extension (Supabase > Database > Extensions; this turns it on if allowed).
do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'dgs-nightly-scoring';
  perform cron.schedule('dgs-nightly-scoring', '0 9 * * *', 'select public.recurve_recent(); select public.run_game_audit();');
exception when others then raise notice 'Nightly job not scheduled (%). Run select public.recurve_recent(); select public.run_game_audit(); by hand.', sqlerrm;
end $$;

-- 5. Library: formats and samples ------------------------------------------------------------------------------
alter table public.game_catalog add column if not exists formats text[] not null default '{}';
alter table public.game_catalog add column if not exists samples int not null default 0;
alter table public.game_catalog add column if not exists read_rate real;
alter table public.game_catalog add column if not exists relearned_at timestamptz;
-- One example result with links removed, for the AI's examples. Not readable by players.
alter table public.game_catalog add column if not exists example text check (example is null or char_length(example) <= 300);
create index if not exists game_catalog_formats on public.game_catalog using gin (formats);
alter table public.game_catalog drop constraint if exists game_catalog_source_check;
alter table public.game_catalog add constraint game_catalog_source_check check (source in ('model','heuristic','share','votes','pick','preset','samples','format','audit'));

-- Audit fixes (Dec 7), from the stored results and the games' own pages:
--   Daily Holes was saved as "points out of 18" (read from "7/18 pured"); it's golf, par read from each result.
--   Krillion and Kegillion: 7 prompts, up to 100 points each; "A perfect Rush is 700 points" (kegillion.io/how-to-play).
--   Perceptle shares "F (38)": a grade with the score out of 100 (the average of its five tests).
update public.game_catalog set scoring = '{"type":"strokes","n":37}', confidence = 0.9, source = 'audit', reason = 'Golf: strokes against each day''s par, read from your result.'
 where key = 'dailyholes.com' and scoring->>'type' <> 'strokes';
update public.game_catalog set scoring = '{"type":"points","n":700}', confidence = 0.9, source = 'audit', reason = '7 prompts, up to 100 points each: your share of 700.'
 where key in ('krillion.io', 'kegillion.io') and not (scoring->>'type' = 'points' and (scoring->>'n')::int = 700);
update public.game_catalog set scoring = '{"type":"points","n":100}', confidence = 0.85, source = 'audit', reason = 'The score in brackets, out of 100.'
 where key = 'perceptle.com' and confidence < 0.85;
insert into public.app_migrations(name) values ('scoring-v8') on conflict do nothing;

-- ---------- Rank blend counts players, not results (Dec 15 audit) ----------
-- The site says "once 10 or more other players have results for a game in the last 30 days" and "pure rank at 50",
-- but curve_score() counted results, so two keen players could switch the blend on alone. Now:
--   * the blend starts once 10+ OTHER PLAYERS have official results for the game in the last 30 days,
--   * its weight is players ÷ 50 (pure rank at 50+ players),
--   * your rank is still against all their results (each result counts, ties half),
--   * the same-day lean starts at 5+ other players on that day's puzzle (fully at 20+).
-- curve_n now holds the number of other players. Safe to run more than once. Re-run recurve_recent() after.
create or replace function public.curve_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; np int; beat int; tie int; nd int; ndp int; dbeat int; dtie int; w numeric; wd numeric; pct numeric;
begin
  if tg_op = 'UPDATE' and new.points = old.points and old.formula_points is not null then new.formula_points := old.formula_points;
  else new.formula_points := new.points; end if;
  new.points := new.formula_points; new.curve_n := null; new.curve_pct := null;
  if not coalesce(new.official, false) or new.cmp is null or new.points <= 0 then return new; end if;
  select count(*), count(distinct s.user_id), count(*) filter (where s.cmp < new.cmp), count(*) filter (where s.cmp = new.cmp),
         count(*) filter (where s.puzzle_date = new.puzzle_date),
         count(distinct s.user_id) filter (where s.puzzle_date = new.puzzle_date),
         count(*) filter (where s.puzzle_date = new.puzzle_date and s.cmp < new.cmp),
         count(*) filter (where s.puzzle_date = new.puzzle_date and s.cmp = new.cmp)
    into n, np, beat, tie, nd, ndp, dbeat, dtie
    from public.scores s
    where s.game_id = new.game_id and s.official and s.cmp is not null and s.user_id <> new.user_id
      and s.puzzle_date between new.puzzle_date - 30 and new.puzzle_date
      and coalesce(s.kind, '') = coalesce(new.kind, '');
  if np < 10 then return new; end if;
  pct := 100.0 * (beat + 0.5 * tie) / n;
  if ndp >= 5 then wd := least(1, ndp / 20.0); pct := (1 - wd) * pct + wd * (100.0 * (dbeat + 0.5 * dtie) / nd); end if;
  w := least(1, np / 50.0);
  new.curve_n := np; new.curve_pct := round(pct);
  new.points := greatest(1, least(100, round((1 - w) * new.formula_points + w * pct)));
  return new;
end $$;
revoke execute on function public.curve_score() from public, anon, authenticated;

-- Re-blend every official result from the last 30 days with the new rule (keeps edit times, like the nightly job).
create or replace function public.recurve_days(p_days int) returns int
language plpgsql security definer set search_path = public as $$
declare k int;
begin
  perform set_config('dgs.rescore', 'on', true);
  update public.scores set points = coalesce(formula_points, points)
   where official and cmp is not null and puzzle_date >= current_date - least(greatest(p_days, 0), 60);
  get diagnostics k = row_count;
  perform set_config('dgs.rescore', '', true);
  return k;
end $$;
revoke execute on function public.recurve_days(int) from public, anon, authenticated;

insert into public.app_migrations(name) values ('scoring-v12') on conflict do nothing;

-- ---------- Group profiles (Dec 15) ----------
-- Ben: you can be in (and start) several groups, and each group has its own profile page with an optional
-- picture, a short "about" line and a colour. Only the group's creator can change its profile (the same person
-- who can remove members). Everyone in the group sees it; an invite link shows the name, picture and about line.
-- The picture is a small square JPEG/PNG/WebP made in the browser (256 px), kept as a data: URL in the row, so no
-- storage bucket is needed. Capped at 80,000 characters (about 60 KB). Safe to run more than once.

alter table public.groups add column if not exists about text;
alter table public.groups add column if not exists image text;
alter table public.groups add column if not exists color text;
do $$ begin
  alter table public.groups add constraint groups_about_len check (about is null or char_length(about) <= 160);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.groups add constraint groups_image_shape check (image is null or (char_length(image) <= 80000 and image ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.groups add constraint groups_color_shape check (color is null or color ~ '^#[0-9a-f]{6}$');
exception when duplicate_object then null; end $$;

-- Change a group's profile. Creator only. Pass the whole profile each time (null/empty clears about, image, color).
create or replace function public.update_group(gid uuid, gname text, gabout text, gimage text, gcolor text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from groups where id = gid and owner = auth.uid()) then
    raise exception 'Only the person who started this group can change its profile'; end if;
  if nullif(trim(gname), '') is null then raise exception 'Give your group a name'; end if;
  if char_length(trim(gname)) > 60 then raise exception 'Group names can be up to 60 letters'; end if;
  if char_length(coalesce(gabout, '')) > 160 then raise exception 'The about line can be up to 160 letters'; end if;
  if nullif(gimage, '') is not null and (char_length(gimage) > 80000 or gimage !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$') then
    raise exception 'That picture didn''t work. Try a smaller JPG or PNG.'; end if;
  update groups set name = trim(gname), about = nullif(trim(coalesce(gabout, '')), ''), image = nullif(gimage, ''),
         color = case when lower(coalesce(gcolor, '')) ~ '^#[0-9a-f]{6}$' then lower(gcolor) end
   where id = gid returning * into g;
  return g;
end $$;

-- Invite preview: now also the group's picture, about line and colour (shown before you join).
drop function if exists public.group_preview(text);
create function public.group_preview(code text)
returns table (name text, owner_name text, members int, about text, image text, color text)
language sql stable security definer set search_path = public as $$
  select g.name, p.display_name, (select count(*)::int from group_members m where m.group_id = g.id), g.about, g.image, g.color
  from groups g left join profiles p on p.id = g.owner
  where g.invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
$$;

-- You can be in up to 50 groups (start up to 20 of them, as before).
create or replace function public.join_group(code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from groups where invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
  if g.id is null then raise exception 'No group with that invite code'; end if;
  if exists (select 1 from group_removed where group_id = g.id and user_id = auth.uid()) then
    raise exception 'The person who started this group removed you, so you can''t rejoin it'; end if;
  if not exists (select 1 from group_members where group_id = g.id and user_id = auth.uid())
     and (select count(*) from group_members where user_id = auth.uid()) >= 50 then
    raise exception 'You can be in up to 50 groups. Leave one to join another.'; end if;
  insert into group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

revoke execute on function public.update_group(uuid, text, text, text, text), public.group_preview(text) from public, anon;
grant execute on function public.update_group(uuid, text, text, text, text), public.group_preview(text), public.join_group(text) to authenticated;
grant execute on function public.group_preview(text) to anon;

insert into public.app_migrations(name) values ('groups-v14') on conflict do nothing;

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
