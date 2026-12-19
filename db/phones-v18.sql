-- ---------- Phone numbers at sign-up (Dec 19) ----------
-- Ben: from now on, ask for a phone number when someone creates an account (email or Google).
-- The number is private: only its owner can read or change it. It is kept in its own table, NOT in profiles,
-- because friends and group members can read profiles. Nobody else sees it on the site, and it is never shown
-- on leaderboards. Only the Daily Game Stack team can read it, in the Supabase dashboard.
-- Numbers are stored in international form (+ country code and digits, e.g. +15551234567). Not verified by SMS.
-- Deleting your account deletes the number (on delete cascade). Safe to run more than once.

create table if not exists public.user_phones (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  phone      text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  updated_at timestamptz not null default now()
);
alter table public.user_phones enable row level security;

drop policy if exists "own phone read" on public.user_phones;
drop policy if exists "own phone add" on public.user_phones;
drop policy if exists "own phone change" on public.user_phones;
drop policy if exists "own phone remove" on public.user_phones;
create policy "own phone read"   on public.user_phones for select to authenticated using (user_id = auth.uid());
create policy "own phone add"    on public.user_phones for insert to authenticated with check (user_id = auth.uid());
create policy "own phone change" on public.user_phones for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own phone remove" on public.user_phones for delete to authenticated using (user_id = auth.uid());

revoke all on public.user_phones from anon, authenticated;
grant select, insert, update, delete on public.user_phones to authenticated;

create or replace function public.touch_user_phone() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists user_phones_touch on public.user_phones;
create trigger user_phones_touch before update on public.user_phones for each row execute function public.touch_user_phone();
