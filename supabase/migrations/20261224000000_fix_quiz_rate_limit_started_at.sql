-- ============================================================================
-- BoardsBuddy - Hotfix Migration: Quiz Rate-Limit Trigger Column (started_at)
-- Fixes: ERROR: column "created_at" does not exist when non-admin students
-- start a quiz attempt (public.quiz_attempts uses started_at, not created_at).
-- Safe & idempotent: run once in Supabase Dashboard -> SQL Editor.
-- ============================================================================

create index if not exists idx_quiz_attempts_user_started
  on public.quiz_attempts(user_id, started_at desc);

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
