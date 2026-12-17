-- Daily Game Stack v17: results from practice, unlimited or old puzzles don't count against anyone (Dec 17).
-- Runs on every saved result, for every game, after verify_score (which already checks Wordle, Connections and
-- Strands exactly). A result is kept on the player's own tile either way; when a check fails it is saved with
-- official = false (so it never counts against friends, groups or Global) and day_flag says why:
--   'practice'  the share says Unlimited, Practice, Endless, Free play, Archive or Random game
--   'date'      the share carries a date (2026-12-16, 12/16/2026, 16.12.2026, Dec 16, 16 December) that isn't the
--               day it was logged for (one day either way is allowed, for time zones)
--   'number'    the game numbers its puzzles by day, and this puzzle number is off by more than one day.
--               The numbering is learned from everyone's results in the last 21 days: it is trusted once one
--               offset (number minus day) covers 3+ different days and 70%+ of the results. Practice modes give
--               random numbers, so they never form a pattern and can't teach the check a wrong one.
-- Safe to re-run.

alter table public.scores add column if not exists puzzle_no bigint;   -- puzzle number read from the share, if any
alter table public.scores add column if not exists puzzle_series text; -- the word before that number ("checkout")
alter table public.scores add column if not exists day_flag text;      -- why the result doesn't count (see above)
create index if not exists scores_game_no on public.scores (game_id, puzzle_date) where puzzle_no is not null;

-- The puzzle number in a share, and the word just before it (its "series"): "Krillion #145", "Checkout #28",
-- "No. 72", or else the first number on the first line ("Wordle 1,997 5/6", "nerdlegame 1784", "#waffle1781").
-- Scores, times, golf scores, distances and years are not puzzle numbers. The series keeps games with two daily
-- modes apart (Costcodle Classic #1178 and Costcodle Checkout #28 are numbered differently).
create or replace function public.share_puzzle(t text) returns text[]
language plpgsql immutable as $$
declare m text[];
begin
  t := coalesce(t, '');
  m := regexp_match(t, '(?:([[:alpha:]]+)[^[:alnum:]\n]{0,3})?(?:#|\mNo\.)\s*(\d+(?:,\d{3})*)(?![\d.]|[:/]\d)', 'i');
  if m is null then
    m := regexp_match(split_part(t, E'\n', 1),
      '^()\D*?(?<![-+$.\d])(\d+(?:,\d{3})*)(?![\d.,/:%-])(?!\s*(?:pts|points|m|km|mi|yds|s|AD|BC)\M)(?!\s*20\d\d)', 'i');
  end if;
  if m is null then return null; end if;
  return array[lower(coalesce(m[1], '')), regexp_replace(m[2], '\D', '', 'g')];
end $$;

-- Every date written in a share, as candidates (12/09/2026 could be either way round, so both are returned).
create or replace function public.share_dates(t text, near date) returns date[]
language plpgsql immutable as $$
declare out date[] := '{}'; m text[]; mon int; y int;
  months constant text[] := array['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
begin
  t := coalesce(t, '');
  for m in select regexp_matches(t, '(20\d\d)-(\d\d)-(\d\d)', 'g') loop
    begin out := out || make_date(m[1]::int, m[2]::int, m[3]::int); exception when others then null; end;
  end loop;
  for m in select regexp_matches(t, '(?<![\d.])(\d{1,2})[/.](\d{1,2})[/.](20\d\d)(?!\d)', 'g') loop
    begin out := out || make_date(m[3]::int, m[1]::int, m[2]::int); exception when others then null; end;
    begin out := out || make_date(m[3]::int, m[2]::int, m[1]::int); exception when others then null; end;
  end loop;
  -- "Dec 16", "December 16, 2026", "16 December 2026"; with no year, the year nearest the day it was logged for.
  for m in select regexp_matches(t, '\m(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\M(?:,?\s+(20\d\d))?|(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s+(20\d\d))?)', 'gi') loop
    mon := array_position(months, lower(coalesce(m[1], m[5])));
    y := coalesce(m[3], m[6])::int;
    begin
      if y is not null then out := out || make_date(y, mon, coalesce(m[2], m[4])::int);
      else out := out || (select d from unnest(array[extract(year from near)::int - 1, extract(year from near)::int, extract(year from near)::int + 1]) yy,
                          lateral (select make_date(yy, mon, coalesce(m[2], m[4])::int) d) z order by abs(d - near) limit 1);
      end if;
    exception when others then null; end;
  end loop;
  return out;
end $$;

create or replace function public.verify_score_day() returns trigger
language plpgsql security definer set search_path = public as $$
declare t text := coalesce(new.raw, ''); ds date[]; pz text[]; mine bigint; best record; total int;
begin
  new.day_flag := null;
  new.puzzle_no := null; new.puzzle_series := null;
  if new.detail = 'played' or btrim(t) = '' then return new; end if;
  if t ~* '\m(unlimited|practice|endless|free\s?play|archived?|random\s+(puzzle|game|mode))\M' then
    new.day_flag := 'practice';
  else
    ds := public.share_dates(t, new.puzzle_date);
    if cardinality(ds) > 0 then
      if not exists (select 1 from unnest(ds) d where abs(d - new.puzzle_date) <= 1) then new.day_flag := 'date'; end if;
    else
      -- No date in the share: check the puzzle number against the numbering everyone's results follow.
      pz := public.share_puzzle(t);
      new.puzzle_series := pz[1]; new.puzzle_no := pz[2]::numeric::bigint;
      if new.puzzle_no is not null then
        mine := new.puzzle_no - (new.puzzle_date - date '2000-01-01');
        with o as (
          select s.puzzle_no - (s.puzzle_date - date '2000-01-01') off, s.puzzle_date d from public.scores s
          where s.game_id = new.game_id and s.puzzle_no is not null and s.puzzle_series is not distinct from new.puzzle_series and s.id is distinct from new.id
            and s.puzzle_date between new.puzzle_date - 21 and new.puzzle_date + 1)
        select a.off, count(*) n, count(distinct b.d) days, (select count(*) from o) total into best
          from (select distinct off from o) a join o b on b.off between a.off - 1 and a.off + 1
          group by a.off order by count(*) desc, count(distinct b.d) desc limit 1;
        if best.off is not null and best.days >= 3 and best.n >= 0.7 * best.total and abs(mine - best.off) > 1 then
          new.day_flag := 'number';
        end if;
      end if;
    end if;
  end if;
  if new.day_flag is not null then new.official := false; end if;
  return new;
end $$;
-- Named to run after scores_verify and before scores_zcurve (Postgres runs triggers in name order).
drop trigger if exists scores_verify_day on public.scores;
create trigger scores_verify_day before insert or update on public.scores
  for each row execute function public.verify_score_day();

-- Fill in puzzle numbers for the last 30 days so the numbering is known from day one. Only puzzle_no changes:
-- earlier results keep their official status and edit times (this runs with triggers off for this one update).
alter table public.scores disable trigger user;
update public.scores set puzzle_series = (public.share_puzzle(raw))[1], puzzle_no = (public.share_puzzle(raw))[2]::numeric::bigint
  where puzzle_date >= current_date - 30 and coalesce(detail, '') <> 'played' and raw <> ''
    and cardinality(public.share_dates(raw, puzzle_date)) = 0;
alter table public.scores enable trigger user;
