-- ---------- Daily reminders by text (and email), plus group nudge texts: NOT live ----------
-- Dec 17: email reminders (backend only). Dec 27: Ben asked for text reminders to bring players back, an unsubscribe
-- system, and texts for group nudges. Everything here is OFF for everyone until a player turns it on themselves.
--
-- NOT YET RUN on the live database. Run it only with Ben's yes, like the other db/*.sql files. Safe to re-run.
-- Needs db/phones-v18.sql (user_phones) and db/nudges-v18.sql (group_nudges) first; both are live.
--
-- Texts follow the US rules for reminder texts (TCPA and the phone carriers' rules):
--   * Opt-in only. A player ticks an unticked box that says what they'll get; we keep when they ticked it and the
--     exact words they agreed to (sms_consent_at, sms_consent_text). Giving a phone number at sign-up is NOT consent.
--   * Confirmed: after opting in, the player gets one text asking them to reply YES. Nothing else is texted to a
--     number until YES comes back from that number (sms_confirmed_at). This also stops texts to a mistyped number.
--   * Unsubscribe: replying STOP (or STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT, OPTOUT, REVOKE) turns texts off for
--     every account with that number and puts the number on sms_opt_outs. The switch in Me > Settings turns them off
--     too. Changing your phone number pauses texts until the new number is confirmed with YES.
--   * At most one reminder text and one nudge text per player per day (enforced here).
--
-- Pieces:
--   reminder_prefs         one row per player with reminder settings (everything off by default; time + time zone)
--   reminder_log           one row per reminder or nudge attempt (sent, dry run, failed), per channel
--   sms_opt_outs           numbers that replied STOP (kept even if the account is deleted, so we never text them again)
--   set_reminder_prefs()   email reminders on/off (no switch on the site yet)
--   set_text_reminders()   the Text reminders switch on the site (players change only their own row)
--   my_text_reminders()    the site reads the player's own text state
--   reminders_due()        server only: who is due right now, by which channel, what they still have to play
--   reminder_mark()        server only: record what happened to one reminder or nudge text
--   reminder_unsubscribe() server only: the one-click "stop these emails" link
--   sms_confirm_target()   server only: the number to send the "reply YES" text to (rate limited)
--   sms_inbound()          server only: a text that came in (YES, STOP, START)
--   sms_mark_stopped()     server only: a number unsubscribed (replied STOP, or the text sender says so)
--   nudge_claim()          server only: takes group nudges that haven't been texted yet, so each is texted once
--   nudge_text_targets()   server only: who in the group gets a text for a nudge

create table if not exists public.reminder_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,               -- email reminders
  send_at time not null default '19:00',                -- the player's local time
  tz text not null default 'America/New_York' check (char_length(tz) between 1 and 60),
  include_try_game boolean not null default true,       -- "a game to try" line (email only)
  token uuid not null unique default gen_random_uuid(), -- for the email unsubscribe link (no sign-in needed)
  last_sent_on date,                                    -- the player's local date of the last reminder sent
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reminder_prefs add column if not exists sms_on boolean not null default false;      -- text reminders
alter table public.reminder_prefs add column if not exists nudge_texts boolean not null default true;  -- texts for group nudges
alter table public.reminder_prefs add column if not exists sms_consent_at timestamptz;
alter table public.reminder_prefs add column if not exists sms_consent_text text check (char_length(sms_consent_text) <= 600);
alter table public.reminder_prefs add column if not exists sms_phone text;              -- the number that replied YES
alter table public.reminder_prefs add column if not exists sms_confirmed_at timestamptz;
alter table public.reminder_prefs add column if not exists sms_confirm_sent_at timestamptz;
alter table public.reminder_prefs add column if not exists sms_confirm_day date;
alter table public.reminder_prefs add column if not exists sms_confirm_count int not null default 0;
create index if not exists reminder_prefs_on on public.reminder_prefs (enabled) where enabled;
create index if not exists reminder_prefs_sms on public.reminder_prefs (sms_on) where sms_on;

create table if not exists public.reminder_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  local_date date not null,
  status text not null check (status in ('sent','dry_run','failed')),
  channel text not null default 'email' check (channel ~ '^[a-z]{2,20}$'),   -- email, sms, nudge
  games_left int,
  try_game text check (char_length(try_game) <= 200),
  detail text check (char_length(detail) <= 500),
  at timestamptz not null default now()
);
create index if not exists reminder_log_user on public.reminder_log (user_id, local_date);
-- At most one real message per player per local day per channel, whatever happens to the job.
drop index if exists public.reminder_log_one_sent;
create unique index if not exists reminder_log_one_sent_v2 on public.reminder_log (user_id, local_date, channel) where status = 'sent';

create table if not exists public.sms_opt_outs (
  phone text primary key check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  at timestamptz not null default now()
);

alter table public.reminder_prefs enable row level security;
alter table public.reminder_log enable row level security;
alter table public.sms_opt_outs enable row level security;
-- Players can see their own settings; all changes go through set_reminder_prefs / set_text_reminders.
-- The log and the STOP list are server-only.
drop policy if exists reminder_prefs_own on public.reminder_prefs;
create policy reminder_prefs_own on public.reminder_prefs for select to authenticated using (user_id = auth.uid());
revoke all on public.reminder_prefs from anon;
revoke insert, update, delete on public.reminder_prefs from authenticated;
revoke all on public.reminder_log from anon, authenticated;
revoke all on public.sms_opt_outs from anon, authenticated;

-- Group nudges get a column for "texts already sent for this nudge", so each nudge is texted once.
alter table public.group_nudges add column if not exists texted_at timestamptz;

-- Email reminders on/off. The browser passes its own time zone (Intl...timeZone).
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

-- The player's text state, worked out the same way everywhere: 'off', 'pending' (waiting for YES), 'on', or
-- 'stopped' (this number replied STOP before, so it must text START or YES to our number first).
create or replace function public.text_state(r public.reminder_prefs, ph text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when r.user_id is null or not coalesce(r.sms_on, false) or ph is null then 'off'
    when exists (select 1 from public.sms_opt_outs o where o.phone = ph) then 'stopped'
    when r.sms_confirmed_at is not null and r.sms_phone = ph then 'on'
    else 'pending' end;
$$;

-- The Text reminders switch. Turning it on needs a saved phone number and the exact consent words the player
-- ticked (p_consent). Returns the player's text state (see text_state).
-- p_nudges, p_send_at and p_tz can be changed on their own (p_on null keeps texts as they are).
create or replace function public.set_text_reminders(p_on boolean, p_nudges boolean default null, p_send_at time default null,
                                                     p_tz text default null, p_consent text default null)
returns text language plpgsql security definer set search_path = public as $$
declare ph text; r public.reminder_prefs;
begin
  if auth.uid() is null then raise exception 'Sign in to set reminders.'; end if;
  if p_tz is not null and not exists (select 1 from pg_timezone_names where name = p_tz) then
    raise exception 'That time zone isn''t recognised.';
  end if;
  select phone into ph from public.user_phones where user_id = auth.uid();
  if p_on and ph is null then raise exception 'Add your phone number first.'; end if;
  if p_on and coalesce(trim(p_consent), '') = '' then raise exception 'Tick the box to agree to texts first.'; end if;
  insert into public.reminder_prefs (user_id, tz) values (auth.uid(), coalesce(p_tz, 'America/New_York'))
  on conflict (user_id) do nothing;
  update public.reminder_prefs rp set
    sms_on = coalesce(p_on, rp.sms_on),
    nudge_texts = coalesce(p_nudges, rp.nudge_texts),
    send_at = coalesce(p_send_at, rp.send_at),
    tz = coalesce(p_tz, rp.tz),
    sms_consent_at = case when p_on then now() else rp.sms_consent_at end,
    sms_consent_text = case when p_on then left(trim(p_consent), 600) else rp.sms_consent_text end,
    updated_at = now()
  where rp.user_id = auth.uid()
  returning * into r;
  return public.text_state(r, ph);
end $$;
revoke execute on function public.set_text_reminders(boolean, boolean, time, text, text) from public, anon;
grant execute on function public.set_text_reminders(boolean, boolean, time, text, text) to authenticated;

-- For the site: my text state, time, time zone and nudge setting (players read only their own).
create or replace function public.my_text_reminders()
returns table (state text, send_at time, tz text, nudge_texts boolean)
language sql stable security definer set search_path = public as $$
  select public.text_state(rp, (select phone from public.user_phones where user_id = me.uid)),
         coalesce(rp.send_at, '19:00'), coalesce(rp.tz, 'America/New_York'), coalesce(rp.nudge_texts, true)
  from (select auth.uid() uid) me left join public.reminder_prefs rp on rp.user_id = me.uid
  where me.uid is not null;
$$;
revoke execute on function public.my_text_reminders() from public, anon;
grant execute on function public.my_text_reminders() to authenticated;

-- Changing your phone number pauses texts until the new number replies YES; removing it turns texts off.
create or replace function public.reminder_phone_changed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update public.reminder_prefs set sms_on = false, sms_confirmed_at = null, sms_phone = null, updated_at = now() where user_id = old.user_id;
  elsif new.phone is distinct from old.phone then
    update public.reminder_prefs set sms_confirmed_at = null, sms_phone = null, sms_confirm_count = 0, updated_at = now() where user_id = new.user_id;
  end if;
  return null;
end $$;
drop trigger if exists user_phones_reminders on public.user_phones;
create trigger user_phones_reminders after update or delete on public.user_phones
  for each row execute function public.reminder_phone_changed();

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

-- Who should get a reminder right now, and by which channel. Called by send-reminders every 15 minutes or so.
-- A player is due when: it's past their chosen local time today, at least one channel is on and hasn't sent today,
-- they have at least one game (not archived) still unlogged today, and they've logged something in the last
-- 14 days (so people who stopped playing aren't nagged forever). Stops for the day after 3 failed sends.
--   email: email reminders on and their email confirmed (null otherwise)
--   phone: text reminders on, the number confirmed with YES and not on the STOP list (null otherwise)
-- The game to try (email only) is picked at random from the shared library, but the same one all day for the same
-- player (so a retry doesn't change it), only from games several people use and the library is confident about,
-- and never one already on the player's list.
drop function if exists public.reminders_due(timestamptz, int);
create or replace function public.reminders_due(p_now timestamptz default now(), p_limit int default 500)
returns table (user_id uuid, email text, phone text, display_name text, local_date date, tz text,
               games_left jsonb, games_done int, games_total int, streak int, try_game jsonb, token uuid)
language sql stable security definer set search_path = public as $$
  with prefs as (
    select rp.*, (p_now at time zone rp.tz)::date ld, (p_now at time zone rp.tz)::time lt
    from public.reminder_prefs rp
    where rp.enabled or rp.sms_on
  ),
  base as (
    select rp.user_id, rp.tz, rp.token, rp.include_try_game, rp.ld local_date,
           coalesce(p.display_name, 'Player') display_name,
           case when rp.enabled and u.email is not null and u.email_confirmed_at is not null
                 and not exists (select 1 from public.reminder_log l where l.user_id = rp.user_id and l.local_date = rp.ld
                                 and l.channel = 'email' and l.status = 'sent')
                then u.email::text end email,
           case when rp.sms_on and rp.sms_confirmed_at is not null and ph.phone is not null and rp.sms_phone = ph.phone
                 and not exists (select 1 from public.sms_opt_outs o where o.phone = ph.phone)
                 and not exists (select 1 from public.reminder_log l where l.user_id = rp.user_id and l.local_date = rp.ld
                                 and l.channel = 'sms' and l.status = 'sent')
                then ph.phone end phone
    from prefs rp
    join auth.users u on u.id = rp.user_id
    left join public.profiles p on p.id = rp.user_id
    left join public.user_phones ph on ph.user_id = rp.user_id
    where rp.lt >= rp.send_at
  ),
  ready as (select * from base where email is not null or phone is not null),
  games as (
    select b.user_id, g.game_id, coalesce(g.name, g.game_id) name, g.url, g.position,
           exists (select 1 from public.scores s where s.user_id = b.user_id and s.game_id = g.game_id and s.puzzle_date = b.local_date) done
    from ready b join public.user_games g on g.user_id = b.user_id and not g.archived
  ),
  tally as (
    select g.user_id, count(*)::int total, count(*) filter (where g.done)::int done,
           coalesce(jsonb_agg(jsonb_build_object('id', g.game_id, 'name', g.name, 'url', g.url) order by g.position, g.name)
                    filter (where not g.done), '[]'::jsonb) left_
    from games g group by g.user_id
  )
  select b.user_id, b.email, b.phone, b.display_name, b.local_date, b.tz, t.left_, t.done, t.total,
         public.reminder_streak(b.user_id, b.local_date),
         case when b.include_try_game and b.email is not null then (
           select jsonb_build_object('key', c.key, 'name', c.name, 'url', c.url, 'image', c.image)
           from public.game_catalog c
           where c.uses >= 3 and c.confidence >= 0.6
             and not exists (select 1 from public.user_games g where g.user_id = b.user_id
                             and public.reminder_game_key(g.game_id, g.url) = c.key)
           order by md5(b.user_id::text || b.local_date::text || c.key)
           limit 1) end,
         b.token
  from ready b join tally t on t.user_id = b.user_id
  where t.total > t.done
    and exists (select 1 from public.scores s where s.user_id = b.user_id and s.puzzle_date > b.local_date - 14)
    -- a sender that keeps failing for someone (bad address or number) stops after 3 tries that day
    and (select count(*) from public.reminder_log l where l.user_id = b.user_id and l.local_date = b.local_date and l.status = 'failed') < 3
  order by b.user_id
  limit greatest(1, least(coalesce(p_limit, 500), 5000));
$$;

-- Record what happened to one reminder or nudge text (p_channel: email, sms or nudge).
-- Returns false if that channel already sent that day (the job then skips it).
create or replace function public.reminder_mark(p_user uuid, p_local_date date, p_status text, p_games_left int default null,
                                                p_try_game text default null, p_detail text default null, p_channel text default 'email')
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.reminder_log (user_id, local_date, status, channel, games_left, try_game, detail)
  values (p_user, p_local_date, p_status, coalesce(p_channel, 'email'), p_games_left, left(p_try_game, 200), left(p_detail, 500));
  if p_status = 'sent' and coalesce(p_channel, 'email') in ('email', 'sms') then
    update public.reminder_prefs set last_sent_on = greatest(coalesce(last_sent_on, p_local_date), p_local_date) where user_id = p_user;
  end if;
  return true;
exception when unique_violation then return false;
end $$;

-- One-click unsubscribe (the link in every email; also what List-Unsubscribe-Post calls). Turns email reminders off.
create or replace function public.reminder_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.reminder_prefs set enabled = false, updated_at = now() where token = p_token and enabled;
  get diagnostics n = row_count;
  return n > 0 or exists (select 1 from public.reminder_prefs where token = p_token);
end $$;

-- The "reply YES to confirm" text: the number to send it to, or null when it shouldn't go (texts off, already
-- confirmed, number on the STOP list, or too many: one a minute, three a day). Records the attempt.
create or replace function public.sms_confirm_target(p_user uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.reminder_prefs; ph text; today date;
begin
  select * into r from public.reminder_prefs where user_id = p_user for update;
  select phone into ph from public.user_phones where user_id = p_user;
  if r.user_id is null or ph is null or public.text_state(r, ph) <> 'pending' then return null; end if;
  today := (now() at time zone r.tz)::date;
  if r.sms_confirm_sent_at > now() - interval '1 minute' then return null; end if;
  if r.sms_confirm_day = today and r.sms_confirm_count >= 3 then return null; end if;
  update public.reminder_prefs set sms_confirm_sent_at = now(),
    sms_confirm_count = case when sms_confirm_day = today then sms_confirm_count + 1 else 1 end, sms_confirm_day = today
  where user_id = p_user;
  return ph;
end $$;

-- STOP (replied, or reported by the text sender when a send is refused): never text this number again until it
-- texts START or YES, and turn texts off for every account with it.
create or replace function public.sms_mark_stopped(p_phone text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_phone !~ '^\+[1-9][0-9]{6,14}$' then return; end if;
  insert into public.sms_opt_outs (phone) values (p_phone) on conflict (phone) do update set at = now();
  update public.reminder_prefs rp set sms_on = false, sms_confirmed_at = null, sms_phone = null, updated_at = now()
  where rp.sms_phone = p_phone or rp.user_id in (select user_id from public.user_phones where phone = p_phone);
end $$;

-- A text that came in to our number. p_word is its first word, upper case. Returns what happened, so the
-- function knows which reply (if any) to send: 'confirmed', 'stopped', 'started', 'nothing'.
create or replace function public.sms_inbound(p_phone text, p_word text)
returns text language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_phone !~ '^\+[1-9][0-9]{6,14}$' then return 'nothing'; end if;
  if p_word in ('STOP','STOPALL','UNSUBSCRIBE','CANCEL','END','QUIT','OPTOUT','REVOKE') then
    perform public.sms_mark_stopped(p_phone);
    return 'stopped';
  elsif p_word in ('START','UNSTOP') then
    delete from public.sms_opt_outs where phone = p_phone;
    return 'started';
  elsif p_word in ('YES','Y') then
    -- only accounts that ticked the box on the site for this number; YES after STOP means they want texts again
    update public.reminder_prefs rp set sms_confirmed_at = now(), sms_phone = p_phone, updated_at = now()
    from public.user_phones ph
    where ph.user_id = rp.user_id and ph.phone = p_phone and rp.sms_on and rp.sms_consent_at is not null;
    get diagnostics n = row_count;
    if n > 0 then delete from public.sms_opt_outs where phone = p_phone; return 'confirmed'; end if;
  end if;
  return 'nothing';
end $$;

-- Takes the nudges that haven't been texted yet (from the last 3 hours), marking them so each is texted only once.
-- With p_user and p_group: only that player's nudges of that group (the site asks right after a nudge).
create or replace function public.nudge_claim(p_user uuid default null, p_group uuid default null)
returns table (id bigint, group_id uuid, from_user uuid, day date)
language sql security definer set search_path = public as $$
  update public.group_nudges n set texted_at = now()
  where n.texted_at is null and n.created_at > now() - interval '3 hours'
    and (p_user is null or n.from_user = p_user) and (p_group is null or n.group_id = p_group)
  returning n.id, n.group_id, n.from_user, n.day;
$$;

-- Who gets a text for one nudge: everyone else in the group with texts on and confirmed, nudge texts on, not on
-- the STOP list, who hasn't logged a result yet today (their own date) and hasn't had a nudge text today.
create or replace function public.nudge_text_targets(p_group uuid, p_from uuid, p_now timestamptz default now())
returns table (user_id uuid, phone text, local_date date, from_name text, group_name text)
language sql stable security definer set search_path = public as $$
  select m.user_id, ph.phone, (p_now at time zone rp.tz)::date,
         coalesce((select display_name from public.profiles where id = p_from), 'Someone'),
         (select name from public.groups where id = p_group)
  from public.group_members m
  join public.reminder_prefs rp on rp.user_id = m.user_id
  join public.user_phones ph on ph.user_id = m.user_id
  where m.group_id = p_group and m.user_id <> p_from
    and rp.sms_on and rp.nudge_texts and rp.sms_confirmed_at is not null and rp.sms_phone = ph.phone
    and not exists (select 1 from public.sms_opt_outs o where o.phone = ph.phone)
    and not exists (select 1 from public.scores s where s.user_id = m.user_id and s.puzzle_date = (p_now at time zone rp.tz)::date)
    and not exists (select 1 from public.reminder_log l where l.user_id = m.user_id and l.channel = 'nudge'
                    and l.status = 'sent' and l.local_date = (p_now at time zone rp.tz)::date);
$$;

-- Server-only functions: the Edge Function calls them with the project's secret key; players and visitors can't.
revoke execute on function public.text_state(public.reminder_prefs, text) from public, anon, authenticated;
revoke execute on function public.reminder_phone_changed() from public, anon, authenticated;
revoke execute on function public.reminder_streak(uuid, date) from public, anon, authenticated;
revoke execute on function public.reminders_due(timestamptz, int) from public, anon, authenticated;
revoke execute on function public.reminder_mark(uuid, date, text, int, text, text, text) from public, anon, authenticated;
revoke execute on function public.reminder_unsubscribe(uuid) from public, anon, authenticated;
revoke execute on function public.sms_confirm_target(uuid) from public, anon, authenticated;
revoke execute on function public.sms_mark_stopped(text) from public, anon, authenticated;
revoke execute on function public.sms_inbound(text, text) from public, anon, authenticated;
revoke execute on function public.nudge_claim(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.nudge_text_targets(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.reminder_streak(uuid, date) to service_role;
grant execute on function public.reminders_due(timestamptz, int) to service_role;
grant execute on function public.reminder_mark(uuid, date, text, int, text, text, text) to service_role;
grant execute on function public.reminder_unsubscribe(uuid) to service_role;
grant execute on function public.sms_confirm_target(uuid) to service_role;
grant execute on function public.sms_mark_stopped(text) to service_role;
grant execute on function public.sms_inbound(text, text) to service_role;
grant execute on function public.nudge_claim(uuid, uuid) to service_role;
grant execute on function public.nudge_text_targets(uuid, uuid, timestamptz) to service_role;

-- Scheduling (NOT set up; for when Ben says go). With the pg_cron and pg_net extensions on, this calls the
-- function every 15 minutes; it sends reminders to whoever's local reminder time has passed, and texts any group
-- nudge the site didn't already text:
--   select cron.schedule('send-reminders', '*/15 * * * *', $c$
--     select net.http_post(url := 'https://ehhnyosetqsdnhxeyqey.supabase.co/functions/v1/send-reminders',
--                          headers := jsonb_build_object('Authorization', 'Bearer <REMINDERS_CRON_SECRET>'),
--                          body := '{}'::jsonb) $c$);

insert into public.app_migrations(name) values ('reminders-v2-texts') on conflict do nothing;
