-- Chat anti-spam and moderation safeguards. All privileged calls are server-only.
begin;

alter table public.chat_reports
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists review_note text check (review_note is null or char_length(review_note) <= 500);

create index if not exists chat_reports_open_recent
  on public.chat_reports (created_at asc) where status in ('open','reviewing');
create index if not exists chat_messages_author_recent
  on public.chat_messages (user_id, created_at desc);

-- Atomic per-user throttle for server-mediated message submissions:
-- minimum 2 seconds between submissions and at most 10 in each fixed one-minute window.
create or replace function public.consume_chat_message_slot(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if p_user_id is null then
    return false;
  end if;

  insert into public.chat_rate_limits as limits
    (user_id, last_message_at, messages_in_window, window_started_at, updated_at)
  values (p_user_id, now(), 1, now(), now())
  on conflict (user_id) do update
    set messages_in_window = case
          when limits.window_started_at is null
            or limits.window_started_at <= now() - interval '1 minute' then 1
          else limits.messages_in_window + 1
        end,
        window_started_at = case
          when limits.window_started_at is null
            or limits.window_started_at <= now() - interval '1 minute' then now()
          else limits.window_started_at
        end,
        last_message_at = now(),
        updated_at = now()
    where (limits.last_message_at is null
           or limits.last_message_at <= now() - interval '2 seconds')
      and (limits.window_started_at is null
           or limits.window_started_at <= now() - interval '1 minute'
           or limits.messages_in_window < 10)
  returning user_id into v_user_id;

  return v_user_id is not null;
end;
$$;

revoke all on function public.consume_chat_message_slot(uuid) from public, anon, authenticated;
grant execute on function public.consume_chat_message_slot(uuid) to service_role;

comment on function public.consume_chat_message_slot(uuid) is
  'Atomic chat send throttle; callable only by trusted server service_role.';

commit;
