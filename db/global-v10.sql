-- ---------- Global leaderboard, launch (Dec 8) ----------
-- Everyone on Daily Game Stack on one board, scored exactly like the Friends board.
-- Dec 8 update: p_game picks one game's leaders (same scoring, that game only; it needs 2+ players this month),
-- and 'menu' lists the games for the picker, most players first.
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
