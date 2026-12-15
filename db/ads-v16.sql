-- ---------- Two ad spots, counted separately (v16, Dec 15) ----------
-- The site has two places a sponsored game can show:
--   'games' = the big banner card under your games (every screen; every click before this file counts here)
--   'today' = the smaller card beside the Today card (computers only)
-- Each click now records its spot, so each spot can later be sold to a different game and reported on its own.
-- Safe to run more than once. Run in Supabase > SQL Editor (or the Management API), as with the other db/*.sql files.

alter table public.ad_clicks add column if not exists placement text not null default 'games';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ad_clicks_placement_check') then
    alter table public.ad_clicks add constraint ad_clicks_placement_check check (placement ~ '^[a-z]{2,20}$');
  end if;
  -- one row per person, per sponsor, per kind, per day, per SPOT
  if exists (select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
             where c.conname = 'ad_clicks_pkey' group by c.conname having not bool_or(a.attname = 'placement')) then
    alter table public.ad_clicks drop constraint ad_clicks_pkey;
    alter table public.ad_clicks add primary key (sponsor, kind, visitor, day, placement);
  end if;
end $$;

create or replace function public.log_ad_click(p_sponsor text, p_kind text, p_visitor text, p_placement text)
returns void language plpgsql security definer set search_path = public as $$
declare v text; pl text := coalesce(lower(p_placement), 'games');
begin
  if p_kind not in ('try','add') or p_sponsor !~ '^[a-z0-9.-]{3,100}$' then return; end if;
  if pl not in ('games','today') then pl := 'games'; end if;
  v := case when auth.uid() is not null then 'u:' || auth.uid()::text
            when p_visitor ~ '^[A-Za-z0-9_-]{8,64}$' then 'a:' || p_visitor
            else null end;
  if v is null then return; end if;
  insert into public.ad_clicks(sponsor, kind, visitor, user_id, placement) values (lower(p_sponsor), p_kind, v, auth.uid(), pl)
  on conflict do nothing;
end $$;
revoke execute on function public.log_ad_click(text, text, text, text) from public;
grant execute on function public.log_ad_click(text, text, text, text) to anon, authenticated;

-- The old 3-argument call (pages opened before this update) still works and counts as the 'games' spot.
create or replace function public.log_ad_click(p_sponsor text, p_kind text, p_visitor text)
returns void language sql security definer set search_path = public as $$
  select public.log_ad_click(p_sponsor, p_kind, p_visitor, 'games');
$$;
revoke execute on function public.log_ad_click(text, text, text) from public;
grant execute on function public.log_ad_click(text, text, text) to anon, authenticated;

-- Totals per sponsor and spot:  select * from ad_click_totals;   (or ad_click_daily for day by day)
drop view if exists public.ad_click_totals;
drop view if exists public.ad_click_daily;
create view public.ad_click_totals as
  select sponsor, placement,
         count(*) filter (where kind = 'try')                           as try_clicks,
         count(*) filter (where kind = 'try' and user_id is not null)   as try_clicks_signed_in,
         count(distinct visitor) filter (where kind = 'try')            as people_who_clicked_try,
         count(*) filter (where kind = 'add')                           as added_to_games,
         min(day) as first_day, max(day) as last_day
  from public.ad_clicks group by sponsor, placement order by sponsor, placement;
create view public.ad_click_daily as
  select sponsor, placement, day,
         count(*) filter (where kind = 'try')                         as try_clicks,
         count(*) filter (where kind = 'try' and user_id is not null) as try_clicks_signed_in,
         count(*) filter (where kind = 'add')                         as added_to_games
  from public.ad_clicks group by sponsor, placement, day order by day desc, sponsor, placement;
revoke all on public.ad_clicks, public.ad_click_totals, public.ad_click_daily from anon, authenticated;

-- Owner stats (backend only): the sponsors list now has one row per sponsor and spot.
create or replace function public.owner_stats(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  n int := greatest(7, least(coalesce(p_days, 30), 365));
  t date := (now() at time zone 'America/New_York')::date;
  d0 date := t - (n - 1);
  out jsonb;
begin
  if auth.uid() is not null and not public.is_site_owner() then raise exception 'Only for the site owner.'; end if;
  with
  days as (select generate_series(d0, t, interval '1 day')::date as day),
  pv as (select * from public.page_views where user_id is null or user_id not in (select user_id from public.site_owners)),
  su as (select (created_at at time zone 'America/New_York')::date as day, count(*) as n from auth.users group by 1),
  pl as (select puzzle_date as day, count(distinct user_id) as players, count(*) as results from public.scores
         where puzzle_date >= d0 - 30 group by 1),
  vi as (select day, count(*) as visitors, count(user_id) as signed_in, sum(views) as views,
                count(*) filter (where app) as app from pv where day >= d0 group by 1),
  ad as (select day, count(*) filter (where kind = 'try') as try_clicks, count(*) filter (where kind = 'add') as adds
         from public.ad_clicks where day >= d0 group by 1),
  series as (
    select d.day, coalesce(su.n, 0) as signups,
           (select count(*) from auth.users u where (u.created_at at time zone 'America/New_York')::date <= d.day) as users,
           coalesce(pl.players, 0) as players, coalesce(pl.results, 0) as results,
           (select count(distinct s.user_id) from public.scores s where s.puzzle_date between d.day - 6 and d.day) as weekly_players,
           coalesce(vi.visitors, 0) as visitors, coalesce(vi.signed_in, 0) as visitors_signed_in,
           coalesce(vi.views, 0) as views, coalesce(vi.app, 0) as visitors_app,
           coalesce(ad.try_clicks, 0) as try_clicks, coalesce(ad.adds, 0) as adds
    from days d left join su using (day) left join pl using (day) left join vi using (day) left join ad using (day)
    order by d.day)
  select jsonb_build_object(
    'today', t, 'days', n,
    'tracking_since', (select min(day) from public.page_views),
    'totals', jsonb_build_object(
      'users', (select count(*) from auth.users),
      'users_with_results', (select count(distinct user_id) from public.scores),
      'results', (select count(*) from public.scores),
      'groups', (select count(*) from public.groups),
      'signups_period', (select count(*) from auth.users where (created_at at time zone 'America/New_York')::date >= d0),
      'players_today', (select count(distinct user_id) from public.scores where puzzle_date = t),
      'players_7d', (select count(distinct user_id) from public.scores where puzzle_date > t - 7),
      'players_30d', (select count(distinct user_id) from public.scores where puzzle_date > t - 30),
      'visitors_today', (select count(*) from pv where day = t),
      'visitors_7d', (select count(distinct visitor) from pv where day > t - 7),
      'visitors_period', (select count(distinct visitor) from pv where day >= d0),
      'views_period', (select coalesce(sum(views), 0) from pv where day >= d0),
      'returning_period', (select count(*) from (select visitor from pv where day >= d0 group by visitor having count(*) > 1) x)),
    'series', (select jsonb_agg(to_jsonb(s)) from series s),
    'referrers', coalesce((select jsonb_agg(x) from (select ref, count(*) as visitors from pv where day >= d0 and ref is not null
                                                     group by ref order by 2 desc, 1 limit 8) x), '[]'::jsonb),
    'sponsors', coalesce((select jsonb_agg(x) from (
        select sponsor, placement,
               count(*) filter (where kind = 'try')                         as try_clicks,
               count(*) filter (where kind = 'try' and user_id is not null) as try_clicks_signed_in,
               count(distinct visitor) filter (where kind = 'try')          as people,
               count(*) filter (where kind = 'add')                         as adds,
               count(*) filter (where kind = 'try' and day >= d0)           as try_period,
               count(*) filter (where kind = 'add' and day >= d0)           as adds_period,
               min(day) as first_day, max(day) as last_day
        from public.ad_clicks group by sponsor, placement order by count(*) desc, sponsor, placement) x), '[]'::jsonb)
  ) into out;
  return out;
end $$;
revoke execute on function public.owner_stats(int) from public, anon, authenticated;   -- backend only: run it from the SQL editor
