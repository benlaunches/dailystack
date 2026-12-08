-- ---------- Owner stats: visitors, users and sponsored clicks (v10, Dec 8) ----------
-- Backend only: the site never shows these numbers. owner_stats refuses every account not listed in site_owners;
-- Ben's private dashboard reads it from the database directly.
-- Visitors are counted without cookies or third-party trackers: each browser keeps a random id (the same one
-- the Featured ad clicks already use), the page sends it once per page load, and the database stores only a
-- hash of it, one row per browser per day (New York time), with how many times the site was opened that day.
-- Safe to run more than once.

-- Who can open the stats page. Add someone with:
--   insert into public.site_owners(user_id) select id from auth.users where email = 'them@example.com';
create table if not exists public.site_owners (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.site_owners enable row level security;   -- no policies: only the functions below read it
revoke all on public.site_owners from anon, authenticated;

create table if not exists public.page_views (
  day      date not null default ((now() at time zone 'America/New_York')::date),
  visitor  text not null check (char_length(visitor) = 32),        -- first 32 hex characters of sha256(browser id)
  user_id  uuid references auth.users(id) on delete set null,     -- set when the visitor was signed in that day
  views    int  not null default 1 check (views between 1 and 100000),
  ref      text check (ref is null or char_length(ref) <= 100),   -- the site they came from (host only), first visit of the day
  app      boolean not null default false,                        -- opened from the home-screen app
  first_at timestamptz not null default now(),
  last_at  timestamptz not null default now(),
  primary key (day, visitor)
);
create index if not exists page_views_visitor on public.page_views (visitor);
alter table public.page_views enable row level security;   -- no policies: nobody reads or writes it from the site directly
revoke all on public.page_views from anon, authenticated;

create or replace function public.log_visit(p_visitor text, p_ref text default null, p_app boolean default false)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare h text; r text;
begin
  if p_visitor is null or p_visitor !~ '^[A-Za-z0-9_-]{8,64}$' then return; end if;
  h := left(encode(digest('dgs-visit:' || p_visitor, 'sha256'), 'hex'), 32);
  r := lower(substring(coalesce(p_ref, '') from '^[a-z0-9.-]{1,100}$'));
  if r = '' or r like '%dailygamestack.com' then r := null; end if;
  insert into public.page_views(visitor, user_id, ref, app) values (h, auth.uid(), r, coalesce(p_app, false))
  on conflict (day, visitor) do update
    set views = least(page_views.views + 1, 100000), last_at = now(),
        user_id = coalesce(excluded.user_id, page_views.user_id),
        app = page_views.app or excluded.app;
end $$;
revoke execute on function public.log_visit(text, text, boolean) from public;
grant execute on function public.log_visit(text, text, boolean) to anon, authenticated;

create or replace function public.is_site_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.site_owners where user_id = auth.uid());
$$;
revoke execute on function public.is_site_owner() from public, anon, authenticated;

-- Everything the owner dashboard shows (select public.owner_stats(30); in the SQL editor), for the last p_days days (7 to 365). Owners' own visits are left out.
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
        select sponsor,
               count(*) filter (where kind = 'try')                         as try_clicks,
               count(*) filter (where kind = 'try' and user_id is not null) as try_clicks_signed_in,
               count(distinct visitor) filter (where kind = 'try')          as people,
               count(*) filter (where kind = 'add')                         as adds,
               count(*) filter (where kind = 'try' and day >= d0)           as try_period,
               count(*) filter (where kind = 'add' and day >= d0)           as adds_period,
               min(day) as first_day, max(day) as last_day
        from public.ad_clicks group by sponsor order by count(*) desc, sponsor) x), '[]'::jsonb)
  ) into out;
  return out;
end $$;
revoke execute on function public.owner_stats(int) from public, anon, authenticated;   -- backend only: run it from the SQL editor
