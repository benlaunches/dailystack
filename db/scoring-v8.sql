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
