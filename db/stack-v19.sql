-- ---------- Daily stack vs other games (Dec 21) ----------
-- Ben: the Games page has two sections, "Your daily stack" (the games Open your stack opens and Today counts) and
-- "Your other games" (added, but not in the stack). Players drag tiles between them.
-- One column on user_games says which section a game is in. Every existing game starts in the daily stack, so
-- nothing changes for anyone until they move a game. Scores and leaderboards don't look at it.
-- Until this runs, the site keeps the split on each device and saves games without the column. Safe to run more than once.

alter table public.user_games add column if not exists in_stack boolean not null default true;
