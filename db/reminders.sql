-- ---------- Daily reminders: backend only, NOT live (Dec 17) ----------
-- A once-a-day "track your games" nudge: which of your games you still haven't logged today, your streak, and one
-- random game from the shared library to try. Everything here is OFF until someone opts in, and nothing in the
-- site lets anyone opt in yet. Sending is done by the send-reminders Edge Function, which only does a dry run
-- until REMINDERS_LIVE=yes and an email sender key are set (see supabase/functions/send-reminders/index.ts).
--
-- NOT YET RUN on the live database. Run it only with Ben's yes, like the other db/*.sql files. Safe to re-run.
--
-- Pieces:
--   reminder_prefs        one row per player who has reminder settings (off by default; time + time zone)
--   reminder_log          one row per reminder attempt (sent, dry run, failed), so nobody gets two in a day
--   set_reminder_prefs()  for a future settings switch on the site (players change only their own row)
--   reminders_due()       server only: who is due right now, what they still have to play, streak, a game to try
--   reminder_mark()       server only: record what happened to one reminder
--   reminder_unsubscribe() server only: the one-click "stop these emails" link

create table if not exists public.reminder_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  send_at time not null default '19:00',                -- the player's local time
  tz text not null default 'America/New_York' check (char_length(tz) between 1 and 60),
  include_try_game boolean not null default true,       -- "a game to try" line
  token uuid not null unique default gen_random_uuid(), -- for the unsubscribe link (no sign-in needed)
  last_sent_on date,                                    -- the player's local date of the last reminder sent
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reminder_prefs_on on public.reminder_prefs (enabled) where enabled;

create table if not exists public.reminder_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  local_date date not null,
  status text not null check (status in ('sent','dry_run','failed')),
  channel text not null default 'email' check (channel ~ '^[a-z]{2,20}$'),
  games_left int,
  try_game text check (char_length(try_game) <= 200),
  detail text check (char_length(detail) <= 500),
  at timestamptz not null default now()
);
create index if not exists reminder_log_user on public.reminder_log (user_id, local_date);
-- At most one real reminder per player per local day, whatever happens to the job.
create unique index if not exists reminder_log_one_sent on public.reminder_log (user_id, local_date) where status = 'sent';

alter table public.reminder_prefs enable row level security;
alter table public.reminder_log enable row level security;
-- Players can see their own settings; all changes go through set_reminder_prefs. The log is server-only.
drop policy if exists reminder_prefs_own on public.reminder_prefs;
create policy reminder_prefs_own on public.reminder_prefs for select to authenticated using (user_id = auth.uid());
revoke all on public.reminder_prefs from anon;
revoke insert, update, delete on public.reminder_prefs from authenticated;
revoke all on public.reminder_log from anon, authenticated;

-- For a future on/off switch in Me > Settings. The browser passes its own time zone (Intl...timeZone).
create or replace function public.set_reminder_prefs(p_enabled boolean, p_send_at time default null, p_tz text default null,
                                                     p_try_game boolean default null)
returns public.reminder_prefs language plpgsql security definer set search_path = public as $$
declare r public.reminder_prefs;
begin
  if auth.uid() is null then raise exception 'Sign in to set reminders.'; end if;
  if p_tz is not null and not exists (select 1 from pg_timezone_names where name = p_tz) then
    raise exception 'That time zone isn''t recognised.';
  end if;
  insert into public.reminder_prefs as rp (user_id, enabled, send_at, tz, include_try_game)
  values (auth.uid(), coalesce(p_enabled, false), coalesce(p_send_at, '19:00'), coalesce(p_tz, 'America/New_York'), coalesce(p_try_game, true))
  on conflict (user_id) do update set
    enabled = coalesce(p_enabled, rp.enabled),
    send_at = coalesce(p_send_at, rp.send_at),
    tz = coalesce(p_tz, rp.tz),
    include_try_game = coalesce(p_try_game, rp.include_try_game),
    updated_at = now()
  returning * into r;
  return r;
end $$;
revoke execute on function public.set_reminder_prefs(boolean, time, text, boolean) from public, anon;
grant execute on function public.set_reminder_prefs(boolean, time, text, boolean) to authenticated;

-- The site's streak, same rules as streakInfo() in index.html: days in a row with at least one score; today
-- doesn't break it until it's over; every 7 days in a row earns a freeze (bank up to 2); a missed day spends one.
create or replace function public.reminder_streak(p_user uuid, p_today date)
returns int language plpgsql stable security definer set search_path = public as $$
declare d date; first date; streak int := 0; run int := 0; freezes int := 0; played boolean;
begin
  select min(puzzle_date) into first from public.scores where user_id = p_user and puzzle_date <= p_today;
  if first is null then return 0; end if;
  d := first;
  while d < p_today loop
    played := exists (select 1 from public.scores where user_id = p_user and puzzle_date = d);
    if played then streak := streak + 1; run := run + 1; if run % 7 = 0 then freezes := least(2, freezes + 1); end if;
    elsif streak > 0 and freezes > 0 then freezes := freezes - 1;
    else streak := 0; run := 0; end if;
    d := d + 1;
  end loop;
  if exists (select 1 from public.scores where user_id = p_user and puzzle_date = p_today) then streak := streak + 1; end if;
  return streak;
end $$;

-- Library key for a tile, the same shape as game_catalog.key (host without www + path, lower case, no trailing /).
create or replace function public.reminder_game_key(p_game_id text, p_url text)
returns text language sql immutable as $$
  select coalesce(
    case when p_game_id like 'site:%' then rtrim(lower(substr(p_game_id, 6)), '/') end,
    rtrim(regexp_replace(lower(regexp_replace(coalesce(p_url, ''), '[?#].*$', '')), '^https?://(www\.)?', ''), '/'));
$$;

-- Who should get a reminder right now. Called by the send-reminders function every 15 minutes or so.
-- A player is due when: reminders are on, it's past their chosen local time today, they haven't had one today,
-- they have at least one game (not archived) still unlogged today, and they've logged something in the last
-- 14 days (so people who stopped playing aren't nagged forever). Stops for the day after 3 failed sends.
-- The game to try is picked at random from the shared library, but the same one all day for the same player
-- (so a retry doesn't change it), only from games several people use and the library is confident about, and
-- never one already on the player's list.
create or replace function public.reminders_due(p_now timestamptz default now(), p_limit int default 500)
returns table (user_id uuid, email text, display_name text, local_date date, tz text,
               games_left jsonb, games_done int, games_total int, streak int, try_game jsonb, token uuid)
language sql stable security definer set search_path = public as $$
  with base as (
    select rp.user_id, u.email::text email, coalesce(p.display_name, 'Player') display_name, rp.tz, rp.token,
           rp.include_try_game, (p_now at time zone rp.tz)::date local_date
    from public.reminder_prefs rp
    join auth.users u on u.id = rp.user_id
    left join public.profiles p on p.id = rp.user_id
    where rp.enabled
      and u.email is not null and u.email_confirmed_at is not null
      and (p_now at time zone rp.tz)::time >= rp.send_at
      and (rp.last_sent_on is null or rp.last_sent_on < (p_now at time zone rp.tz)::date)
  ),
  games as (
    select b.user_id, g.game_id, coalesce(g.name, g.game_id) name, g.url, g.position,
           exists (select 1 from public.scores s where s.user_id = b.user_id and s.game_id = g.game_id and s.puzzle_date = b.local_date) done
    from base b join public.user_games g on g.user_id = b.user_id and not g.archived
  ),
  tally as (
    select g.user_id, count(*)::int total, count(*) filter (where g.done)::int done,
           coalesce(jsonb_agg(jsonb_build_object('id', g.game_id, 'name', g.name, 'url', g.url) order by g.position, g.name)
                    filter (where not g.done), '[]'::jsonb) left_
    from games g group by g.user_id
  )
  select b.user_id, b.email, b.display_name, b.local_date, b.tz, t.left_, t.done, t.total,
         public.reminder_streak(b.user_id, b.local_date),
         case when b.include_try_game then (
           select jsonb_build_object('key', c.key, 'name', c.name, 'url', c.url, 'image', c.image)
           from public.game_catalog c
           where c.uses >= 3 and c.confidence >= 0.6
             and not exists (select 1 from public.user_games g where g.user_id = b.user_id
                             and public.reminder_game_key(g.game_id, g.url) = c.key)
           order by md5(b.user_id::text || b.local_date::text || c.key)
           limit 1) end,
         b.token
  from base b join tally t on t.user_id = b.user_id
  where t.total > t.done
    and exists (select 1 from public.scores s where s.user_id = b.user_id and s.puzzle_date > b.local_date - 14)
    -- a sender that keeps failing for someone (bad address) stops after 3 tries that day
    and (select count(*) from public.reminder_log l where l.user_id = b.user_id and l.local_date = b.local_date and l.status = 'failed') < 3
  order by b.user_id
  limit greatest(1, least(coalesce(p_limit, 500), 5000));
$$;

-- Record what happened to one reminder. 'sent' also stops any more reminders for that player that day.
-- Returns false if a reminder was already sent that day (the job then skips it).
create or replace function public.reminder_mark(p_user uuid, p_local_date date, p_status text, p_games_left int default null,
                                                p_try_game text default null, p_detail text default null, p_channel text default 'email')
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.reminder_log (user_id, local_date, status, channel, games_left, try_game, detail)
  values (p_user, p_local_date, p_status, coalesce(p_channel, 'email'), p_games_left, left(p_try_game, 200), left(p_detail, 500));
  if p_status = 'sent' then
    update public.reminder_prefs set last_sent_on = greatest(coalesce(last_sent_on, p_local_date), p_local_date) where user_id = p_user;
  end if;
  return true;
exception when unique_violation then return false;
end $$;

-- One-click unsubscribe (the link in every email; also what List-Unsubscribe-Post calls). Turns reminders off.
create or replace function public.reminder_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.reminder_prefs set enabled = false, updated_at = now() where token = p_token and enabled;
  get diagnostics n = row_count;
  return n > 0 or exists (select 1 from public.reminder_prefs where token = p_token);
end $$;

-- Server-only functions: the Edge Function calls them with the project's secret key; players and visitors can't.
revoke execute on function public.reminder_streak(uuid, date) from public, anon, authenticated;
revoke execute on function public.reminders_due(timestamptz, int) from public, anon, authenticated;
revoke execute on function public.reminder_mark(uuid, date, text, int, text, text, text) from public, anon, authenticated;
revoke execute on function public.reminder_unsubscribe(uuid) from public, anon, authenticated;
grant execute on function public.reminder_streak(uuid, date) to service_role;
grant execute on function public.reminders_due(timestamptz, int) to service_role;
grant execute on function public.reminder_mark(uuid, date, text, int, text, text, text) to service_role;
grant execute on function public.reminder_unsubscribe(uuid) to service_role;

-- Scheduling (NOT set up; for when Ben says go). With the pg_cron and pg_net extensions on, this calls the
-- function every 15 minutes; it then sends to whoever's local reminder time has passed:
--   select cron.schedule('send-reminders', '*/15 * * * *', $c$
--     select net.http_post(url := 'https://ehhnyosetqsdnhxeyqey.supabase.co/functions/v1/send-reminders',
--                          headers := jsonb_build_object('Authorization', 'Bearer <REMINDERS_CRON_SECRET>'),
--                          body := '{}'::jsonb) $c$);

insert into public.app_migrations(name) values ('reminders-v1') on conflict do nothing;
