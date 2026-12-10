-- ---------- New-game scoring review feed (Dec 10) ----------
-- Ben's rule: every game added to Daily Game Stack gets its scoring reviewed. A GitHub check
-- (.github/workflows/new-games.yml, tests/new-games.mjs) reads this list every day, finds games nobody has reviewed
-- yet (or whose rule changed since), and a daily Claude review checks each one against the game's own rules page.
--
-- What it returns is game information only, the same the shared library already shows everyone signed in:
-- address, name, picture, scoring rule, how sure the library is, the shapes of results seen (numbers replaced by 9),
-- one example share text, how many results it can read (a %), and the names of the latest audit's problems (that run only,
-- so a problem fixed since doesn't linger for a second day).
-- No players, no user ids, no counts of people. So the check can call it with the site's public key.
-- Safe to run more than once.

create or replace function public.review_feed() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', c.key, 'url', c.url, 'name', c.name, 'image', c.image, 'scoring', c.scoring,
      'confidence', c.confidence, 'source', c.source, 'reason', c.reason,
      'learned_at', c.learned_at, 'relearned_at', c.relearned_at,
      'formats', c.formats[1:5], 'example', case when public.looks_pasted(c.example) then left(c.example, 300) end,
      'read_rate', c.read_rate,
      'has_results', exists (select 1 from public.scores s where s.game_id = 'site:' || c.key and s.puzzle_date >= current_date - 30),
      'issues', (select coalesce(jsonb_agg(distinct a.issue), '[]'::jsonb) from public.game_audit a
                 where a.game_id = 'site:' || c.key and a.run_at = (select max(run_at) from public.game_audit where game_id = '*'))
    ) order by c.learned_at desc), '[]'::jsonb)
  from public.game_catalog c
$$;
revoke execute on function public.review_feed() from public;
grant execute on function public.review_feed() to anon, authenticated;
