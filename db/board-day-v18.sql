-- Daily Game Stack v18: the same puzzle is compared on the same day, whatever the player's time zone (Dec 19).
-- Some games move to the next puzzle at midnight UTC (7 PM Eastern), e.g. Noillirk. An evening player in the US
-- logs that puzzle on their own calendar day, a day before everyone else who plays it, so the two never met on
-- the leaderboards. Each result now also gets board_date, the puzzle's own day, and the leaderboards compare on it:
--   * the share carries a date (Daily Orbs "December 17 2026"): that date, when it's within a day of puzzle_date;
--   * the share carries a daily puzzle number (Noillirk "No. 83"): the day that number belongs to, learned from
--     everyone's results in the last 21 days (the most common number-minus-day, seen on 3+ days and in at least
--     half the results), when that's within a day of puzzle_date;
--   * otherwise the player's own day (puzzle_date), which is what every game used until now.
-- puzzle_date is unchanged: your own tiles, today's card and streaks still follow your calendar.
-- If one player logged the same puzzle on two days, the leaderboards count the first one.
-- Needs v17 (daily-check-v17.sql). Safe to re-run.

alter table public.scores add column if not exists board_date date;
create index if not exists scores_board_date on public.scores (board_date, game_id) where official;

create or replace function public.puzzle_board_date(p_game text, p_series text, p_no bigint, p_raw text, p_day date, p_id bigint)
returns date language plpgsql stable security definer set search_path = public as $$
declare ds date[]; pick date; best record;
begin
  if p_day is null then return null; end if;
  ds := public.share_dates(p_raw, p_day);
  if cardinality(ds) > 0 then
    select x into pick from unnest(ds) x where abs(x - p_day) <= 1 order by abs(x - p_day), x limit 1;
    return coalesce(pick, p_day);
  end if;
  if p_no is null then return p_day; end if;
  with o as (
    select s.puzzle_no - (s.puzzle_date - date '2000-01-01') off, s.puzzle_date dd from public.scores s
    where s.game_id = p_game and s.puzzle_no is not null and s.puzzle_series is not distinct from p_series
      and s.id is distinct from p_id and s.day_flag is null and s.puzzle_date between p_day - 21 and p_day + 1)
  select off, count(*) n, count(distinct dd) days, (select count(*) from o) total into best
    from o group by off order by count(*) desc, count(distinct dd) desc, off limit 1;
  if best.off is null or best.days < 3 or best.n * 2 < best.total then return p_day; end if;
  pick := date '2000-01-01' + (p_no - best.off)::int;
  return case when abs(pick - p_day) <= 1 then pick else p_day end;
end $$;
revoke all on function public.puzzle_board_date(text, text, bigint, text, date, bigint) from public, anon, authenticated;

-- Set on every save, after verify_score_day has read the puzzle number ("scores_verify_e" runs after
-- "scores_verify_day" and before "scores_zcurve": Postgres runs triggers in name order).
create or replace function public.set_board_date() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.day_flag is not null or new.detail = 'played' then new.board_date := new.puzzle_date;
  else new.board_date := public.puzzle_board_date(new.game_id, new.puzzle_series, new.puzzle_no, new.raw, new.puzzle_date, new.id);
  end if;
  return new;
end $$;
create or replace trigger scores_verify_e before insert or update on public.scores
  for each row execute function public.set_board_date();

-- Global leaderboard: compare on board_date, one result per player per puzzle (the first logged).
create or replace function public.global_board(p_days int default 7, p_limit int default 50, p_today date default null, p_game text default null)
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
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
  with res as (           -- official, scored results in the last 30 days, on the puzzle's own day, first per player
    select distinct on (s.user_id, s.game_id, coalesce(s.board_date, s.puzzle_date))
           s.user_id, s.game_id, s.game_name, coalesce(s.board_date, s.puzzle_date) puzzle_date, s.points, s.kind, s.cmp from scores s
    where s.official and coalesce(s.detail, '') <> 'played' and coalesce(s.kind, '') <> 'done'
      and coalesce(s.board_date, s.puzzle_date) between today - 29 and today
    order by s.user_id, s.game_id, coalesce(s.board_date, s.puzzle_date), s.created_at, s.id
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

-- Fill in board_date for every result (only that column changes; triggers are off for this one update).
alter table public.scores disable trigger user;
update public.scores set board_date = case when day_flag is not null or detail = 'played' then puzzle_date
  else public.puzzle_board_date(game_id, puzzle_series, puzzle_no, raw, puzzle_date, id) end;
alter table public.scores enable trigger user;
