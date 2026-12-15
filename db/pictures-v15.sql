-- ---------- Profile pictures + picture screening (Dec 15) ----------
-- Ben: players get a profile picture too, and inappropriate pictures must be kept off the site.
-- Ben picked "free check now, AI later" (Dec 15):
--   1. The browser checks every picture with a free on-device model (NSFWJS) before it can be saved,
--      for profile pictures and group pictures alike. Explicit pictures never leave the device.
--   2. Anyone who can see a picture can report it. When 3 different players report the same picture it is taken
--      down by itself, and every report also lands in public.reports (kind 'picture') for Ben.
--   3. Ben can take any picture down by hand: select public.owner_remove_picture('profile' or 'group', '<id>');
--   4. A picture that was taken down can't be put back: its fingerprint goes on a block list.
-- The on-device check can be got around by someone who calls the database directly, which is why 2-4 exist.
-- A server-side AI check (an Edge Function with an API key) can be added later without changing this file's tables.
-- Pictures are small square JPEGs made in the browser (128 px), kept as data: URLs, so no storage bucket is needed.
-- Safe to run more than once.

alter table public.profiles add column if not exists avatar text;
do $$ begin
  alter table public.profiles add constraint profiles_avatar_shape check (avatar is null or (char_length(avatar) <= 40000 and avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
exception when duplicate_object then null; end $$;

-- Reports can now be about a picture.
alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('scoring', 'bug', 'game', 'idea', 'other', 'picture'));

-- Fingerprints of pictures that were taken down (sha256 of the data: URL). Nobody reads these from the site.
create table if not exists public.picture_blocks (
  hash       text primary key,
  reason     text not null check (reason in ('reports', 'owner')),
  created_at timestamptz not null default now()
);
alter table public.picture_blocks enable row level security;   -- no policies
revoke all on public.picture_blocks from anon, authenticated;

-- One row per player per reported picture, so one person can't take a picture down alone.
create table if not exists public.picture_reports (
  kind       text not null check (kind in ('profile', 'group')),
  target     uuid not null,
  hash       text not null,
  reporter   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (kind, target, hash, reporter)
);
alter table public.picture_reports enable row level security;  -- no policies
revoke all on public.picture_reports from anon, authenticated;

create or replace function public.picture_hash(img text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(digest(coalesce(img, ''), 'sha256'), 'hex');
$$;
revoke execute on function public.picture_hash(text) from public, anon, authenticated;

create or replace function public.picture_ok(img text, cap int) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select img is not null and char_length(img) <= cap and img ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'
     and not exists (select 1 from picture_blocks b where b.hash = picture_hash(img));
$$;
revoke execute on function public.picture_ok(text, int) from public, anon, authenticated;

-- Set or clear your own profile picture. Empty or null clears it.
create or replace function public.set_avatar(img text) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if nullif(img, '') is null then update profiles set avatar = null where id = auth.uid(); return null; end if;
  if exists (select 1 from picture_blocks b where b.hash = picture_hash(img)) then
    raise exception 'That picture was taken down after reports, so it can''t be used. Pick a different one.'; end if;
  if not picture_ok(img, 40000) then raise exception 'That picture didn''t work. Try a different photo.'; end if;
  update profiles set avatar = img where id = auth.uid();
  return img;
end $$;

-- Group profiles: same as groups-v14, plus the block list. Keeping the group's current picture is always allowed.
create or replace function public.update_group(gid uuid, gname text, gabout text, gimage text, gcolor text) returns public.groups
language plpgsql security definer set search_path = public, extensions as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from groups where id = gid and owner = auth.uid();
  if g.id is null then raise exception 'Only the person who started this group can change its profile'; end if;
  if nullif(trim(gname), '') is null then raise exception 'Give your group a name'; end if;
  if char_length(trim(gname)) > 60 then raise exception 'Group names can be up to 60 letters'; end if;
  if char_length(coalesce(gabout, '')) > 160 then raise exception 'The about line can be up to 160 letters'; end if;
  if nullif(gimage, '') is not null and gimage is distinct from g.image then
    if exists (select 1 from picture_blocks b where b.hash = picture_hash(gimage)) then
      raise exception 'That picture was taken down after reports, so it can''t be used. Pick a different one.'; end if;
    if not picture_ok(gimage, 80000) then raise exception 'That picture didn''t work. Try a smaller JPG or PNG.'; end if;
  end if;
  update groups set name = trim(gname), about = nullif(trim(coalesce(gabout, '')), ''), image = nullif(gimage, ''),
         color = case when lower(coalesce(gcolor, '')) ~ '^#[0-9a-f]{6}$' then lower(gcolor) end
   where id = gid returning * into g;
  return g;
end $$;

-- Take a picture down: clear it everywhere it's used and block its fingerprint.
create or replace function public.take_down_picture(p_kind text, p_target uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare img text;
begin
  if p_kind = 'profile' then select avatar into img from profiles where id = p_target;
  elsif p_kind = 'group' then select image into img from groups where id = p_target;
  else raise exception 'Unknown picture kind'; end if;
  if img is null then return false; end if;
  insert into picture_blocks(hash, reason) values (picture_hash(img), p_reason) on conflict do nothing;
  update profiles set avatar = null where avatar = img;
  update groups set image = null where image = img;
  return true;
end $$;
revoke execute on function public.take_down_picture(text, uuid, text) from public, anon, authenticated;

-- Report a picture you can see (a friend's or group member's profile picture, or a group's picture).
-- Returns true when this report took the picture down (3 different players).
create or replace function public.report_picture(p_kind text, p_target uuid, p_note text default null) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare img text; h text; n int; nm text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_kind = 'profile' then
    if p_target = auth.uid() then raise exception 'That''s your own picture. You can change it on the Me page.'; end if;
    if not public.shares_group(p_target) then raise exception 'That picture isn''t there any more.'; end if;
    select avatar, display_name into img, nm from profiles where id = p_target;
  elsif p_kind = 'group' then
    if not exists (select 1 from group_members where group_id = p_target and user_id = auth.uid()) then
      raise exception 'That picture isn''t there any more.'; end if;
    select image, name into img, nm from groups where id = p_target;
  else raise exception 'Pick what this is about.'; end if;
  if img is null then raise exception 'That picture isn''t there any more.'; end if;
  if (select count(*) from picture_reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Thanks! You''ve sent a lot today. Please try again tomorrow.'; end if;
  h := picture_hash(img);
  insert into picture_reports(kind, target, hash, reporter) values (p_kind, p_target, h, auth.uid()) on conflict do nothing;
  if found then
    insert into reports(user_id, kind, game_name, message, page)
    values (auth.uid(), 'picture', left(case when p_kind = 'group' then 'Group: ' else 'Player: ' end || coalesce(nm, '?'), 80),
            left('Picture reported (' || p_kind || ' ' || p_target || ', picture ' || left(h, 12) || ')'
                 || coalesce(': ' || nullif(btrim(p_note), ''), ''), 2000), '#picture');
  end if;
  select count(distinct reporter) into n from picture_reports where hash = h;
  if n >= 3 then perform take_down_picture(p_kind, p_target, 'reports'); return true; end if;
  return false;
end $$;

-- Ben's manual take-down (SQL editor / Management API only).
create or replace function public.owner_remove_picture(p_kind text, p_target uuid) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is not null and not public.is_site_owner() then raise exception 'Only for the site owner.'; end if;
  return public.take_down_picture(p_kind, p_target, 'owner');
end $$;
revoke execute on function public.owner_remove_picture(text, uuid) from public, anon, authenticated;

revoke execute on function public.set_avatar(text), public.report_picture(text, uuid, text), public.update_group(uuid, text, text, text, text) from public, anon;
grant execute on function public.set_avatar(text), public.report_picture(text, uuid, text), public.update_group(uuid, text, text, text, text) to authenticated;

insert into public.app_migrations(name) values ('pictures-v15') on conflict do nothing;
