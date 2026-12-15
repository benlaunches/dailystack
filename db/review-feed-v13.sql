-- ---------- Review feed: players' scoring flags (Dec 15) ----------
-- Ben: the paste screens get "Scoring doesn't make sense? Flag it for review". Those land in reports (kind 'scoring')
-- with the pasted result. review_feed() now also says how many unread scoring flags each library game has in the last
-- 30 days (a count only: no players, no text), so the daily new-game review picks the game up again.
-- Safe to run more than once.

create or replace function public.review_feed() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', c.key, 'url', c.url, 'name', c.name, 'image', c.image, 'scoring', c.scoring,
      'confidence', c.confidence, 'source', c.source, 'reason', c.reason,
      'learned_at', c.learned_at, 'relearned_at', c.relearned_at,
      'formats', c.formats[1:5], 'example', case when public.looks_pasted(c.example) then left(c.example, 300) end,
      'read_rate', c.read_rate,
      'player_flags', (select count(*) from public.reports r where r.kind = 'scoring' and r.status = 'new'
                       and r.game_id = 'site:' || c.key and r.created_at > now() - interval '30 days'),
      'has_results', exists (select 1 from public.scores s where s.game_id = 'site:' || c.key and s.puzzle_date >= current_date - 30),
      'issues', (select coalesce(jsonb_agg(distinct a.issue), '[]'::jsonb) from public.game_audit a
                 where a.game_id = 'site:' || c.key and a.run_at = (select max(run_at) from public.game_audit where game_id = '*'))
    ) order by c.learned_at desc), '[]'::jsonb)
  from public.game_catalog c
$$;
revoke execute on function public.review_feed() from public;
grant execute on function public.review_feed() to anon, authenticated;
