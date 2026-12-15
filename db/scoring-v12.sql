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
