-- ---------- Group profiles (Dec 15) ----------
-- Ben: you can be in (and start) several groups, and each group has its own profile page with an optional
-- picture, a short "about" line and a colour. Only the group's creator can change its profile (the same person
-- who can remove members). Everyone in the group sees it; an invite link shows the name, picture and about line.
-- The picture is a small square JPEG/PNG/WebP made in the browser (256 px), kept as a data: URL in the row, so no
-- storage bucket is needed. Capped at 80,000 characters (about 60 KB). Safe to run more than once.

alter table public.groups add column if not exists about text;
alter table public.groups add column if not exists image text;
alter table public.groups add column if not exists color text;
do $$ begin
  alter table public.groups add constraint groups_about_len check (about is null or char_length(about) <= 160);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.groups add constraint groups_image_shape check (image is null or (char_length(image) <= 80000 and image ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.groups add constraint groups_color_shape check (color is null or color ~ '^#[0-9a-f]{6}$');
exception when duplicate_object then null; end $$;

-- Change a group's profile. Creator only. Pass the whole profile each time (null/empty clears about, image, color).
create or replace function public.update_group(gid uuid, gname text, gabout text, gimage text, gcolor text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from groups where id = gid and owner = auth.uid()) then
    raise exception 'Only the person who started this group can change its profile'; end if;
  if nullif(trim(gname), '') is null then raise exception 'Give your group a name'; end if;
  if char_length(trim(gname)) > 60 then raise exception 'Group names can be up to 60 letters'; end if;
  if char_length(coalesce(gabout, '')) > 160 then raise exception 'The about line can be up to 160 letters'; end if;
  if nullif(gimage, '') is not null and (char_length(gimage) > 80000 or gimage !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$') then
    raise exception 'That picture didn''t work. Try a smaller JPG or PNG.'; end if;
  update groups set name = trim(gname), about = nullif(trim(coalesce(gabout, '')), ''), image = nullif(gimage, ''),
         color = case when lower(coalesce(gcolor, '')) ~ '^#[0-9a-f]{6}$' then lower(gcolor) end
   where id = gid returning * into g;
  return g;
end $$;

-- Invite preview: now also the group's picture, about line and colour (shown before you join).
drop function if exists public.group_preview(text);
create function public.group_preview(code text)
returns table (name text, owner_name text, members int, about text, image text, color text)
language sql stable security definer set search_path = public as $$
  select g.name, p.display_name, (select count(*)::int from group_members m where m.group_id = g.id), g.about, g.image, g.color
  from groups g left join profiles p on p.id = g.owner
  where g.invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
$$;

-- You can be in up to 50 groups (start up to 20 of them, as before).
create or replace function public.join_group(code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from groups where invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
  if g.id is null then raise exception 'No group with that invite code'; end if;
  if exists (select 1 from group_removed where group_id = g.id and user_id = auth.uid()) then
    raise exception 'The person who started this group removed you, so you can''t rejoin it'; end if;
  if not exists (select 1 from group_members where group_id = g.id and user_id = auth.uid())
     and (select count(*) from group_members where user_id = auth.uid()) >= 50 then
    raise exception 'You can be in up to 50 groups. Leave one to join another.'; end if;
  insert into group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

revoke execute on function public.update_group(uuid, text, text, text, text), public.group_preview(text) from public, anon;
grant execute on function public.update_group(uuid, text, text, text, text), public.group_preview(text), public.join_group(text) to authenticated;
grant execute on function public.group_preview(text) to anon;

insert into public.app_migrations(name) values ('groups-v14') on conflict do nothing;
