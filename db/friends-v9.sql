-- ---------- Personal friends lists: requests, usernames, search (v9, Dec 7) ----------
-- Every player has their own friends list. A friendship needs both people: one sends a request (from search,
-- a friend code or a friend link) and the other accepts. Groups are separate: group members see each other's
-- scores on the Groups tab without being friends (shares_group, above, is unchanged).
-- Existing friendships are kept: each one was made by someone opening the other person's friend link.
-- Safe to run more than once.

-- Usernames: lower-case letters, digits and _, 3 to 20 characters, unique. Everyone gets one made from their name.
alter table public.profiles add column if not exists username text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_username_shape') then
    alter table public.profiles add constraint profiles_username_shape check (username is null or username ~ '^[a-z0-9_]{3,20}$');
  end if;
end $$;
create unique index if not exists profiles_username_key on public.profiles (username);

create or replace function public.pick_username(base text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare b text := left(lower(regexp_replace(coalesce(base, ''), '[^A-Za-z0-9_]', '', 'g')), 15); u text;
begin
  if char_length(b) < 3 then b := 'player'; end if;
  u := b;
  while exists (select 1 from profiles where username = u) loop
    u := b || (1000 + floor(random() * 9000))::int;
  end loop;
  return u;
end $$;

create or replace function public.profiles_set_username() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.username is null then new.username := public.pick_username(new.display_name); end if;
  return new;
end $$;
drop trigger if exists profiles_username on public.profiles;
create trigger profiles_username before insert on public.profiles
  for each row execute function public.profiles_set_username();

-- Existing players get a username once (oldest accounts pick first).
do $$ declare r record; begin
  for r in select id, display_name from public.profiles where username is null order by created_at loop
    update public.profiles set username = public.pick_username(r.display_name) where id = r.id;
  end loop;
end $$;

-- People can change only their own display name directly. Usernames go through set_username (checks + nice errors).
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

create or replace function public.set_username(u text) returns text
language plpgsql security definer set search_path = public as $$
declare v text := lower(btrim(coalesce(u, ''), ' @'));
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if v !~ '^[a-z0-9_]{3,20}$' then raise exception 'Use 3 to 20 letters, numbers or _ for your username'; end if;
  if exists (select 1 from profiles where username = v and id <> auth.uid()) then raise exception 'That username is taken. Try another.'; end if;
  update profiles set username = v where id = auth.uid();
  return v;
end $$;

-- Friend requests. Only the functions below read or write them.
create table if not exists public.friend_requests (
  from_id uuid not null references auth.users(id) on delete cascade,
  to_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'declined')),
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index if not exists friend_requests_to on public.friend_requests (to_id);
alter table public.friend_requests enable row level security; -- no policies: functions only
revoke all on public.friend_requests from anon, authenticated;

-- Where you stand with someone: 'friend', 'sent' (you asked), 'incoming' (they asked you) or 'none'.
create or replace function public.friend_status(other uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from friendships where user_id = auth.uid() and friend_id = other) then 'friend'
    when exists (select 1 from friend_requests where from_id = other and to_id = auth.uid() and status = 'pending') then 'incoming'
    when exists (select 1 from friend_requests where from_id = auth.uid() and to_id = other) then 'sent'
    else 'none' end;
$$;

-- Send a request. If they already asked you, you're friends straight away.
-- A declined request still shows as "sent" to the sender, and sending again does nothing (no nagging).
create or replace function public.request_friend(other uuid) returns text
language plpgsql security definer set search_path = public as $$
declare s text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if other is null or not exists (select 1 from profiles where id = other) then raise exception 'We couldn''t find that player'; end if;
  if other = auth.uid() then raise exception 'That''s you. Send your link to a friend instead.'; end if;
  s := public.friend_status(other);
  if s = 'friend' then return 'friend'; end if;
  if exists (select 1 from friend_requests where from_id = other and to_id = auth.uid()) then
    -- They asked first (even if you declined before): asking back accepts.
    if (select count(*) from friendships where user_id = auth.uid()) >= 200 then raise exception 'You can have up to 200 friends'; end if;
    delete from friend_requests where (from_id = other and to_id = auth.uid()) or (from_id = auth.uid() and to_id = other);
    insert into friendships (user_id, friend_id) values (auth.uid(), other), (other, auth.uid()) on conflict do nothing;
    return 'friend';
  end if;
  if s = 'sent' then return 'sent'; end if;
  if (select count(*) from friend_requests where from_id = auth.uid() and status = 'pending') >= 50 then
    raise exception 'You have 50 requests waiting. Wait for some to be accepted first.'; end if;
  if (select count(*) from friendships where user_id = auth.uid()) >= 200 then raise exception 'You can have up to 200 friends'; end if;
  insert into friend_requests (from_id, to_id) values (auth.uid(), other) on conflict do nothing;
  return 'sent';
end $$;

-- From a friend code or friend link.
create or replace function public.request_friend_code(code text) returns table (id uuid, name text, status text)
language plpgsql security definer set search_path = public as $$
declare o profiles;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into o from profiles p where p.friend_code = upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));
  if o.id is null then raise exception 'That friend code isn''t right. Check it and try again.'; end if;
  if o.id = auth.uid() then raise exception 'That''s your own friend code. Send it to a friend instead.'; end if;
  return query select o.id, o.display_name, public.request_friend(o.id);
end $$;
-- Older pages called add_friend: it now sends a request too (never makes friends without the other person's yes).
create or replace function public.add_friend(code text) returns table (id uuid, name text)
language sql security definer set search_path = public as $$
  select r.id, r.name from public.request_friend_code(code) r;
$$;

create or replace function public.answer_friend_request(other uuid, accept boolean) returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from friend_requests where from_id = other and to_id = auth.uid() and status = 'pending') then
    raise exception 'That request isn''t there any more'; end if;
  if accept then
    if (select count(*) from friendships where user_id = auth.uid()) >= 200 then raise exception 'You can have up to 200 friends'; end if;
    delete from friend_requests where (from_id = other and to_id = auth.uid()) or (from_id = auth.uid() and to_id = other);
    insert into friendships (user_id, friend_id) values (auth.uid(), other), (other, auth.uid()) on conflict do nothing;
    return 'friend';
  end if;
  update friend_requests set status = 'declined' where from_id = other and to_id = auth.uid();
  return 'none';
end $$;

create or replace function public.cancel_friend_request(other uuid) returns void
language sql security definer set search_path = public as $$
  delete from friend_requests where from_id = auth.uid() and to_id = other;
$$;

-- Removing a friend takes you off each other's lists. Either of you can ask again later.
create or replace function public.remove_friend(other uuid) returns void
language sql security definer set search_path = public as $$
  delete from friendships where (user_id = auth.uid() and friend_id = other) or (user_id = other and friend_id = auth.uid());
  delete from friend_requests where (from_id = auth.uid() and to_id = other) or (from_id = other and to_id = auth.uid());
$$;

-- Requests you've received (waiting for your answer) and sent (waiting for theirs).
create or replace function public.my_friend_requests()
returns table (id uuid, name text, username text, incoming boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.username, true, r.created_at
    from friend_requests r join profiles p on p.id = r.from_id
   where r.to_id = auth.uid() and r.status = 'pending'
  union all
  select p.id, p.display_name, p.username, false, r.created_at
    from friend_requests r join profiles p on p.id = r.to_id
   where r.from_id = auth.uid()
  order by 5 desc;
$$;

-- Find people by username or name (2+ characters). Shows names and usernames only, never scores.
create or replace function public.search_people(q text)
returns table (id uuid, name text, username text, status text)
language plpgsql stable security definer set search_path = public as $$
declare v text := lower(btrim(coalesce(q, ''), ' @')); pat text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if char_length(v) < 2 then return; end if;
  pat := replace(replace(replace(left(v, 40), '\', '\\'), '%', '\%'), '_', '\_');
  return query
    select p.id, p.display_name, p.username, public.friend_status(p.id)
      from profiles p
     where p.id <> auth.uid()
       and (p.username like pat || '%' or lower(p.display_name) like '%' || pat || '%')
     order by (p.username = v) desc, (p.username like pat || '%') desc, (lower(p.display_name) like pat || '%') desc,
              char_length(p.display_name), p.display_name
     limit 12;
end $$;

-- Privacy: wiping your data also clears your friend requests.
create or replace function public.delete_my_data() returns void
language plpgsql security definer set search_path = public as $$
declare gids uuid[];
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select array_agg(group_id) into gids from group_members where user_id = auth.uid();
  delete from scores where user_id = auth.uid();
  delete from user_games where user_id = auth.uid();
  delete from group_members where user_id = auth.uid();
  delete from friendships where user_id = auth.uid() or friend_id = auth.uid();
  delete from friend_requests where from_id = auth.uid() or to_id = auth.uid();
  delete from game_catalog_votes where user_id = auth.uid();
  delete from game_learn_log where user_id = auth.uid();
  update game_catalog set learned_by = null where learned_by = auth.uid(); -- the game stays in the shared library
  delete from groups g where g.id = any(coalesce(gids, '{}')) and not exists (select 1 from group_members m where m.group_id = g.id);
end $$;

revoke execute on function public.pick_username(text), public.profiles_set_username(), public.set_username(text),
  public.friend_status(uuid), public.request_friend(uuid), public.request_friend_code(text), public.add_friend(text),
  public.answer_friend_request(uuid, boolean), public.cancel_friend_request(uuid), public.remove_friend(uuid),
  public.my_friend_requests(), public.search_people(text) from public, anon;
grant execute on function public.set_username(text), public.friend_status(uuid), public.request_friend(uuid),
  public.request_friend_code(text), public.add_friend(text), public.answer_friend_request(uuid, boolean),
  public.cancel_friend_request(uuid), public.remove_friend(uuid), public.my_friend_requests(), public.search_people(text)
  to authenticated;
