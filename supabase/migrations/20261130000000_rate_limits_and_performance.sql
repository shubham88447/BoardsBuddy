-- ============================================================================
-- BoardsBuddy - Migration: Priority 3 & 4 Rate Limiting & Performance Indexes
-- Run once in Supabase Dashboard -> SQL Editor (idempotent & non-destructive).
-- ============================================================================

-- 1. Performance Indexes for Student & Admin Queries
create index if not exists idx_resources_board_class_type_pub
  on public.resources(board_id, class_id, type, is_published, created_at desc);

create index if not exists idx_quiz_attempts_user_submitted
  on public.quiz_attempts(user_id, submitted_at desc);

create index if not exists idx_quiz_attempts_user_started
  on public.quiz_attempts(user_id, started_at desc);

create index if not exists idx_contact_messages_email_created
  on public.contact_messages(lower(email), created_at desc);

create index if not exists idx_contact_messages_created_at
  on public.contact_messages(created_at desc);

-- 2. Server-Side Contact Form Rate Limiting Trigger (Atomic via Advisory Locks)
--    Serializes concurrent bursts per sender & globally to prevent race-condition bypasses:
--      * Max 1 message per 30 seconds from the same email (or user_id)
--      * Max 3 messages per 10 minutes from the same email (or user_id)
--      * Global anti-flood ceiling of 30 submissions per minute
create or replace function public.enforce_contact_message_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_clean_email text := lower(trim(coalesce(new.email, '')));
  v_sender_key text := coalesce(new.user_id::text, v_clean_email);
  v_recent_sender_count integer;
  v_latest_sender_at timestamp with time zone;
  v_recent_global_count integer;
begin
  -- Serialize concurrent inserts for the same sender and globally within this transaction
  perform pg_advisory_xact_lock(hashtext('bb_contact_sender:' || v_sender_key));
  perform pg_advisory_xact_lock(hashtext('bb_contact_global'));

  select count(*), max(created_at)
  into v_recent_sender_count, v_latest_sender_at
  from public.contact_messages
  where created_at > (v_now - interval '10 minutes')
    and (
      lower(trim(email)) = v_clean_email
      or (new.user_id is not null and user_id = new.user_id)
    );

  if v_latest_sender_at is not null and v_latest_sender_at > (v_now - interval '30 seconds') then
    raise exception 'Rate limit exceeded: please wait 30 seconds before submitting another message.';
  end if;

  if v_recent_sender_count >= 3 then
    raise exception 'Rate limit exceeded: too many messages submitted recently.';
  end if;

  select count(*)
  into v_recent_global_count
  from public.contact_messages
  where created_at > (v_now - interval '1 minute');

  if v_recent_global_count >= 30 then
    raise exception 'Rate limit exceeded: service is busy, please try again shortly.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_contact_message_rate_limit on public.contact_messages;
create trigger trg_contact_message_rate_limit
  before insert on public.contact_messages
  for each row
  execute function public.enforce_contact_message_rate_limit();

-- 3. Server-Side Quiz Attempt Rate Limiting Trigger (Atomic via Advisory Lock)
--    Prevents rapid concurrent quiz creation spam (max 15 attempts per 10 min per user).
create or replace function public.enforce_quiz_attempt_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recent_attempts integer;
begin
  if new.user_id is not null and not public.is_admin() then
    perform pg_advisory_xact_lock(hashtext('bb_quiz_user:' || new.user_id::text));

    select count(*)
    into v_recent_attempts
    from public.quiz_attempts
    where user_id = new.user_id
      and started_at > (timezone('utc'::text, now()) - interval '10 minutes');

    if v_recent_attempts >= 15 then
      raise exception 'Rate limit exceeded: too many quiz sessions started recently. Please wait a few minutes.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_quiz_attempt_rate_limit on public.quiz_attempts;
create trigger trg_quiz_attempt_rate_limit
  before insert on public.quiz_attempts
  for each row
  execute function public.enforce_quiz_attempt_rate_limit();
