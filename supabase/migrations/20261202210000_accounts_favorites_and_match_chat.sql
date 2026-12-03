-- Giallo Scores: account profiles, synced favorites and secure match chat foundation.
-- Apply only after creating the Supabase project and reviewing its auth settings.
-- All privileged message writes/moderation must go through server endpoints that
-- validate the end-user JWT. Never put SUPABASE_SERVICE_ROLE_KEY in the browser.

begin;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Hincha',
  created_at timestamptz not null default now(),
  constraint profiles_display_name_length check (char_length(btrim(display_name)) between 1 and 32)
);

create or replace function public.handle_new_giallo_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_giallo_user() from public, anon, authenticated;

drop trigger if exists on_giallo_auth_user_created on auth.users;
create trigger on_giallo_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_giallo_user();

create table if not exists public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  team_id bigint not null check (team_id > 0),
  team_name text not null check (char_length(btrim(team_name)) between 1 and 100),
  created_at timestamptz not null default now(),
  primary key (user_id, team_id)
);

create table if not exists public.chat_rooms (
  id text primary key check (char_length(id) between 1 and 80),
  competition_id text not null check (char_length(competition_id) between 1 and 80),
  competition_name text not null check (char_length(btrim(competition_name)) between 1 and 100),
  home_team text not null check (char_length(btrim(home_team)) between 1 and 100),
  away_team text not null check (char_length(btrim(away_team)) between 1 and 100),
  kickoff_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_id text not null references public.chat_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  moderation_state text not null default 'pending'
    check (moderation_state in ('pending', 'visible', 'hidden', 'rejected')),
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_room_visible_recent
  on public.chat_messages (room_id, created_at desc)
  where moderation_state = 'visible';

create table if not exists public.chat_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('abuse', 'discrimination', 'spam', 'personal_data', 'other')),
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);

create table if not exists public.chat_user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- Private moderation records are readable/writable only by the trusted server role.
create table if not exists public.chat_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid not null references auth.users(id) on delete cascade,
  moderator_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('warning', 'temporary_suspension', 'ban', 'unban', 'message_hidden', 'message_restored')),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_user_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  suspended_until timestamptz,
  permanently_banned boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Persistent send rate-limit state; updated atomically by trusted server code only.
create table if not exists public.chat_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_message_at timestamptz,
  messages_in_window integer not null default 0 check (messages_in_window >= 0),
  window_started_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Fail closed for visitors. No anonymous access to accounts, favorites or chat.
revoke all on table public.profiles, public.favorites, public.chat_rooms,
  public.chat_messages, public.chat_reports, public.chat_user_blocks,
  public.chat_moderation_actions, public.chat_user_status, public.chat_rate_limits
  from public, anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, insert, update (team_name), delete on public.favorites to authenticated;
grant select on public.chat_rooms to authenticated;
grant select on public.chat_messages to authenticated;
grant select, insert, delete on public.chat_user_blocks to authenticated;
-- Report submissions and all message writes/moderation are server-mediated.
grant all on public.profiles, public.favorites, public.chat_rooms,
  public.chat_messages, public.chat_reports, public.chat_user_blocks,
  public.chat_moderation_actions, public.chat_user_status, public.chat_rate_limits
  to service_role;

alter table public.profiles enable row level security;
alter table public.favorites enable row level security;
alter table public.chat_rooms enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reports enable row level security;
alter table public.chat_user_blocks enable row level security;
alter table public.chat_moderation_actions enable row level security;
alter table public.chat_user_status enable row level security;
alter table public.chat_rate_limits enable row level security;

create policy profiles_read_signed_in
  on public.profiles for select to authenticated using (true);
create policy profiles_update_self
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy favorites_read_self
  on public.favorites for select to authenticated
  using ((select auth.uid()) = user_id);
create policy favorites_insert_self
  on public.favorites for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy favorites_update_self
  on public.favorites for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy favorites_delete_self
  on public.favorites for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy chat_rooms_read_signed_in
  on public.chat_rooms for select to authenticated using (true);
create policy chat_messages_read_visible_signed_in
  on public.chat_messages for select to authenticated
  using (
    moderation_state = 'visible'
    and not exists (
      select 1 from public.chat_user_blocks b
      where b.blocker_id = (select auth.uid())
        and b.blocked_id = chat_messages.user_id
    )
  );

create policy chat_blocks_read_self
  on public.chat_user_blocks for select to authenticated
  using ((select auth.uid()) = blocker_id);
create policy chat_blocks_insert_self
  on public.chat_user_blocks for insert to authenticated
  with check ((select auth.uid()) = blocker_id);
create policy chat_blocks_delete_self
  on public.chat_user_blocks for delete to authenticated
  using ((select auth.uid()) = blocker_id);

-- Deliberately no client policies for reports, moderation, bans, rate limits,
-- chat-room writes, or message writes. Configure Realtime only after reviewing
-- the project's publication and these RLS rules.

commit;
