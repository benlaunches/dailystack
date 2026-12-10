-- ---------- Player reports: scoring problems, bugs, game requests (v11, Dec 10) ----------
-- Players send these from the site ("Report a problem" on Me, in the footer, and under any score's explanation).
-- Nobody can read them from the site: only send_report writes, and only the owner reads them
-- (select public.owner_reports(30); in the SQL editor, or Ben's private dashboard).
-- Safe to run more than once.

create table if not exists public.reports (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    uuid references auth.users(id) on delete set null,   -- set when the player was signed in
  visitor    text check (visitor is null or char_length(visitor) = 32),   -- hashed browser id (same as page_views), for the daily limit
  kind       text not null check (kind in ('scoring', 'bug', 'game', 'idea', 'other')),
  game_id    text check (game_id is null or char_length(game_id) <= 200),
  game_name  text check (game_name is null or char_length(game_name) <= 80),
  message    text not null check (char_length(message) between 3 and 2000),
  result     text check (result is null or char_length(result) <= 2000),   -- the pasted result the report is about, if any
  points     int,                                                         -- the score it got
  puzzle_date date,
  reply_ok   boolean not null default false,                              -- the player is happy to be emailed back
  email      text check (email is null or char_length(email) <= 200),     -- only for signed-out players who typed one
  page       text check (page is null or char_length(page) <= 200),       -- e.g. #me, #leaderboard
  device     text check (device is null or char_length(device) <= 300),   -- screen size, phone/computer, browser
  status     text not null default 'new' check (status in ('new', 'seen', 'fixed', 'wontfix')),
  note       text                                                         -- the owner's own note
);
create index if not exists reports_created on public.reports (created_at desc);
alter table public.reports enable row level security;   -- no policies: the site never reads or writes it directly
revoke all on public.reports from anon, authenticated;

create or replace function public.send_report(
  p_kind text, p_message text, p_game_id text default null, p_game_name text default null,
  p_result text default null, p_points int default null, p_day date default null,
  p_reply boolean default false, p_email text default null,
  p_page text default null, p_device text default null, p_visitor text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare h text; m text := btrim(coalesce(p_message, '')); e text := nullif(btrim(coalesce(p_email, '')), '');
begin
  if p_kind is null or p_kind not in ('scoring', 'bug', 'game', 'idea', 'other') then raise exception 'Pick what this is about.'; end if;
  if char_length(m) < 3 then raise exception 'Tell us a little about what happened.'; end if;
  if char_length(m) > 2000 then raise exception 'That''s a bit long. Keep it under 2,000 characters.'; end if;
  if e is not null and e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address doesn''t look right.'; end if;
  if p_visitor ~ '^[A-Za-z0-9_-]{8,64}$' then h := left(encode(digest('dgs-visit:' || p_visitor, 'sha256'), 'hex'), 32); end if;
  if auth.uid() is null and h is null then raise exception 'Please reload the page and try again.'; end if;
  -- Limits: 10 a day per player or browser, 300 a day for the whole site.
  if (select count(*) from public.reports where created_at > now() - interval '1 day'
        and ((auth.uid() is not null and user_id = auth.uid()) or (h is not null and visitor = h))) >= 10 then
    raise exception 'Thanks! You''ve sent a lot today. Please try again tomorrow.';
  end if;
  if (select count(*) from public.reports where created_at > now() - interval '1 day') >= 300 then
    raise exception 'We''re getting a lot of reports right now. Please try again tomorrow.';
  end if;
  insert into public.reports(user_id, visitor, kind, game_id, game_name, message, result, points, puzzle_date, reply_ok, email, page, device)
  values (auth.uid(), h, p_kind, left(nullif(p_game_id, ''), 200), left(nullif(p_game_name, ''), 80), m,
          left(nullif(p_result, ''), 2000), p_points, p_day,
          coalesce(p_reply, false) or (auth.uid() is null and e is not null),
          case when auth.uid() is null then left(e, 200) end,
          left(nullif(p_page, ''), 200), left(nullif(p_device, ''), 300));
end $$;
revoke execute on function public.send_report(text, text, text, text, text, int, date, boolean, text, text, text, text) from public;
grant execute on function public.send_report(text, text, text, text, text, int, date, boolean, text, text, text, text) to anon, authenticated;

-- Everything sent in the last p_days days (1 to 365), newest first, with who sent it. Backend only.
create or replace function public.owner_reports(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_site_owner() then raise exception 'Only for the site owner.'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select r.id, r.created_at, r.kind, r.status, r.game_name, r.game_id, r.message, r.result, r.points, r.puzzle_date,
           coalesce(p.display_name, case when r.user_id is null then 'Signed out' else 'Player' end) as player,
           case when r.reply_ok then coalesce(u.email, r.email) end as reply_to,
           r.page, r.device, r.note
    from public.reports r left join auth.users u on u.id = r.user_id left join public.profiles p on p.id = r.user_id
    where r.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))) x), '[]'::jsonb);
end $$;
revoke execute on function public.owner_reports(int) from public, anon, authenticated;

insert into public.app_migrations(name) values ('reports-v11') on conflict do nothing;
