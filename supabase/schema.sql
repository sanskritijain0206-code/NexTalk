-- =====================================================================
-- NexTalk database schema
-- Run this whole file once in Supabase: SQL Editor -> New query -> Run.
-- It is safe to run again; it drops and recreates NexTalk's own objects.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Clean slate (NexTalk objects only) ----------
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user() cascade;
drop table if exists public.tasks cascade;
drop table if exists public.reactions cascade;
drop table if exists public.messages cascade;
drop table if exists public.channel_members cascade;
drop table if exists public.channels cascade;
drop table if exists public.profiles cascade;

-- ---------- Tables ----------
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text unique not null check (username ~ '^[a-z0-9_.]{3,24}$'),
  full_name    text not null default '',
  avatar_color text not null default '#f4a7c0',
  status       text not null default '',
  created_at   timestamptz not null default now()
);

create table public.channels (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 40),
  description text not null default '',
  is_private  boolean not null default false,
  is_dm       boolean not null default false,
  is_default  boolean not null default false,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index channels_name_unique on public.channels (lower(name)) where not is_dm;

create table public.channel_members (
  channel_id   uuid not null references public.channels(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  joined_at    timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);
create index channel_members_user_idx on public.channel_members (user_id);

create table public.messages (
  id         uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  parent_id  uuid references public.messages(id) on delete cascade,
  content    text not null default '' check (char_length(content) <= 4000),
  attachment jsonb,
  edited_at  timestamptz,
  created_at timestamptz not null default now(),
  check (char_length(content) > 0 or attachment is not null)
);
create index messages_channel_idx on public.messages (channel_id, created_at);
create index messages_parent_idx on public.messages (parent_id);

create table public.reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null check (char_length(emoji) <= 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table public.tasks (
  id          uuid primary key default gen_random_uuid(),
  channel_id  uuid not null references public.channels(id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 200),
  status      text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  assignee_id uuid references public.profiles(id) on delete set null,
  created_by  uuid references public.profiles(id) on delete set null,
  due_date    date,
  created_at  timestamptz not null default now()
);
create index tasks_channel_idx on public.tasks (channel_id);

-- ---------- Helper functions (bypass RLS safely) ----------
create or replace function public.is_member(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from channel_members where channel_id = cid and user_id = auth.uid());
$$;

create or replace function public.can_view(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from channels c
    where c.id = cid
      and ((not c.is_private and not c.is_dm)
           or exists (select 1 from channel_members m where m.channel_id = c.id and m.user_id = auth.uid()))
  );
$$;

-- Create a channel and join it as its first member.
create or replace function public.create_channel(p_name text, p_description text, p_private boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into channels (name, description, is_private, created_by)
  values (lower(regexp_replace(trim(p_name), '\s+', '-', 'g')), coalesce(p_description, ''), coalesce(p_private, false), auth.uid())
  returning id into cid;
  insert into channel_members (channel_id, user_id) values (cid, auth.uid());
  return cid;
end $$;

-- Find or create the direct-message conversation with another person.
create or replace function public.get_or_create_dm(other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select c.id into cid
  from channels c
  where c.is_dm
    and exists (select 1 from channel_members m where m.channel_id = c.id and m.user_id = auth.uid())
    and exists (select 1 from channel_members m where m.channel_id = c.id and m.user_id = other)
    and (select count(*) from channel_members m where m.channel_id = c.id) = case when other = auth.uid() then 1 else 2 end
  limit 1;
  if cid is not null then return cid; end if;

  insert into channels (name, is_dm, is_private, created_by)
  values ('dm', true, true, auth.uid()) returning id into cid;
  insert into channel_members (channel_id, user_id) values (cid, auth.uid());
  if other <> auth.uid() then
    insert into channel_members (channel_id, user_id) values (cid, other);
  end if;
  return cid;
end $$;

-- Add someone to a private channel you belong to.
create or replace function public.add_member(cid uuid, uid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(cid) then raise exception 'Not a member of this channel'; end if;
  if exists (select 1 from channels where id = cid and is_dm) then raise exception 'Cannot add people to a DM'; end if;
  insert into channel_members (channel_id, user_id) values (cid, uid) on conflict do nothing;
end $$;

-- Create a profile and join default channels whenever someone signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base text;
  uname text;
  colors text[] := array['#f4a7c0','#d68aa8','#b9789a','#a78bfa','#7dd3fc','#86efac','#fcd34d','#fda4af'];
begin
  base := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)), '[^a-z0-9_.]', '', 'gi'));
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 20);
  uname := base;
  while exists (select 1 from profiles where username = uname) loop
    uname := base || floor(random() * 9000 + 1000)::int;
  end loop;

  insert into profiles (id, username, full_name, avatar_color)
  values (new.id, uname,
          coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), uname),
          colors[1 + floor(random() * array_length(colors, 1))::int]);

  insert into channel_members (channel_id, user_id)
  select id, new.id from channels where is_default
  on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Row Level Security ----------
alter table public.profiles        enable row level security;
alter table public.channels        enable row level security;
alter table public.channel_members enable row level security;
alter table public.messages        enable row level security;
alter table public.reactions       enable row level security;
alter table public.tasks           enable row level security;

-- profiles
create policy "profiles readable" on public.profiles for select to authenticated using (true);
create policy "update own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- channels (created only through create_channel / get_or_create_dm)
create policy "view channels" on public.channels for select to authenticated using (public.can_view(id));
create policy "creator edits channel" on public.channels for update to authenticated
  using (created_by = auth.uid() and not is_dm) with check (created_by = auth.uid() and not is_dm);
create policy "creator deletes channel" on public.channels for delete to authenticated
  using (created_by = auth.uid() and not is_dm and not is_default);

-- channel_members
create policy "view memberships" on public.channel_members for select to authenticated
  using (user_id = auth.uid() or public.can_view(channel_id));
create policy "join public channel" on public.channel_members for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.channels c where c.id = channel_id and not c.is_private and not c.is_dm));
create policy "update own membership" on public.channel_members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "leave channel" on public.channel_members for delete to authenticated
  using (user_id = auth.uid());

-- messages
create policy "view messages" on public.messages for select to authenticated using (public.can_view(channel_id));
create policy "post messages" on public.messages for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(channel_id));
create policy "edit own messages" on public.messages for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own messages" on public.messages for delete to authenticated
  using (user_id = auth.uid());

-- reactions
create policy "view reactions" on public.reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.can_view(m.channel_id)));
create policy "add reaction" on public.reactions for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.messages m where m.id = message_id and public.can_view(m.channel_id)));
create policy "remove own reaction" on public.reactions for delete to authenticated
  using (user_id = auth.uid());

-- tasks
create policy "view tasks" on public.tasks for select to authenticated using (public.can_view(channel_id));
create policy "create tasks" on public.tasks for insert to authenticated
  with check (created_by = auth.uid() and public.is_member(channel_id));
create policy "update tasks" on public.tasks for update to authenticated
  using (public.is_member(channel_id)) with check (public.is_member(channel_id));
create policy "delete tasks" on public.tasks for delete to authenticated
  using (public.is_member(channel_id));

grant execute on function public.create_channel(text, text, boolean) to authenticated;
grant execute on function public.get_or_create_dm(uuid) to authenticated;
grant execute on function public.add_member(uuid, uuid) to authenticated;

-- ---------- Realtime ----------
alter table public.messages  replica identity full;
alter table public.reactions replica identity full;
alter table public.tasks     replica identity full;
alter table public.channel_members replica identity full;

do $$
declare t text;
begin
  foreach t in array array['messages', 'reactions', 'tasks', 'channels', 'channel_members', 'profiles'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- File storage for attachments ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', true, 10485760)
on conflict (id) do update set public = true, file_size_limit = 10485760;

drop policy if exists "nextalk upload attachments" on storage.objects;
drop policy if exists "nextalk read attachments" on storage.objects;
drop policy if exists "nextalk delete own attachments" on storage.objects;
create policy "nextalk upload attachments" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "nextalk read attachments" on storage.objects for select
  using (bucket_id = 'attachments');
create policy "nextalk delete own attachments" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Starter channels ----------
insert into public.channels (name, description, is_default) values
  ('general',       'Company-wide announcements and work-based matters', true),
  ('random',        'Non-work banter and water-cooler conversation',     true),
  ('project-ideas', 'Share and discuss new ideas',                       true);

-- Join anyone who signed up before this script ran.
insert into public.profiles (id, username, full_name)
select u.id,
       left(lower(regexp_replace(split_part(u.email, '@', 1), '[^a-z0-9_.]', '', 'gi')) || substr(u.id::text, 1, 4), 24),
       split_part(u.email, '@', 1)
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict do nothing;

insert into public.channel_members (channel_id, user_id)
select c.id, p.id from public.channels c cross join public.profiles p where c.is_default
on conflict do nothing;
