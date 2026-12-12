-- ============================================================================
-- BoardsBuddy - Migration: AI Study Assistant Quotas, Limits & Kill Switch
-- Run once in Supabase Dashboard -> SQL Editor (idempotent & non-destructive).
-- ============================================================================

-- 1. Singleton AI Configuration Table (Admin-controlled limits & kill switch)
create table if not exists public.ai_settings (
  id text primary key default 'default' check (id = 'default'),
  is_enabled boolean not null default true,
  vision_enabled boolean not null default false,
  daily_user_limit integer not null default 3 check (daily_user_limit between 1 and 50),
  daily_global_limit integer not null default 30 check (daily_global_limit between 1 and 10000),
  max_input_words integer not null default 300 check (max_input_words between 50 and 1000),
  max_output_tokens integer not null default 700 check (max_output_tokens between 128 and 4096),
  global_cooldown_until timestamp with time zone,
  last_quota_error_at timestamp with time zone,
  last_quota_error_message text,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

insert into public.ai_settings (
  id,
  is_enabled,
  vision_enabled,
  daily_user_limit,
  daily_global_limit,
  max_input_words,
  max_output_tokens
)
values ('default', true, false, 3, 30, 300, 700)
on conflict (id) do nothing;

-- 2. Per-Student Daily Usage Tracking (Zero prompt/chat PII stored)
create table if not exists public.ai_usage_daily (
  usage_date date not null default (timezone('Asia/Kolkata', now()))::date,
  user_id uuid references auth.users(id) on delete cascade not null,
  request_count integer not null default 0 check (request_count >= 0),
  approx_tokens_in integer not null default 0 check (approx_tokens_in >= 0),
  approx_tokens_out integer not null default 0 check (approx_tokens_out >= 0),
  last_request_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (usage_date, user_id)
);

create index if not exists idx_ai_usage_daily_user_date
  on public.ai_usage_daily(user_id, usage_date desc);

-- 3. Strict Row Level Security & Privilege Boundaries
alter table public.ai_settings enable row level security;
alter table public.ai_usage_daily enable row level security;

revoke all on public.ai_settings from public, anon;
grant select, update on public.ai_settings to authenticated;

revoke all on public.ai_usage_daily from public, anon;
revoke insert, update, delete on public.ai_usage_daily from authenticated;
grant select on public.ai_usage_daily to authenticated;

drop policy if exists "Authenticated users can view ai_settings" on public.ai_settings;
create policy "Authenticated users can view ai_settings"
  on public.ai_settings for select to authenticated
  using (true);

drop policy if exists "Admins can update ai_settings" on public.ai_settings;
create policy "Admins can update ai_settings"
  on public.ai_settings for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Users can view own ai_usage_daily" on public.ai_usage_daily;
create policy "Users can view own ai_usage_daily"
  on public.ai_usage_daily for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Admins can view all ai_usage_daily" on public.ai_usage_daily;
create policy "Admins can view all ai_usage_daily"
  on public.ai_usage_daily for select to authenticated
  using (public.is_admin());

-- 4. Atomic Server-Only Quota Reservation RPC (Advisory-Locked)
create or replace function public.consume_ai_quota(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_today date := (timezone('Asia/Kolkata', v_now))::date;
  v_settings public.ai_settings%rowtype;
  v_global_used integer := 0;
  v_user_used integer := 0;
  v_new_user_used integer := 0;
begin
  if p_user_id is null then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'unauthenticated',
      'message', 'Please sign in to use the BoardsBuddy AI Study Assistant.'
    );
  end if;

  -- Serialize concurrent requests globally and per student so limits cannot race
  perform pg_advisory_xact_lock(hashtext('bb_ai_quota_global'));

  insert into public.ai_settings (id)
  values ('default')
  on conflict (id) do nothing;

  select * into v_settings
  from public.ai_settings
  where id = 'default'
  for update;

  if not v_settings.is_enabled then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'disabled',
      'message', 'AI Study Assistant is temporarily disabled by the administrator.'
    );
  end if;

  if v_settings.global_cooldown_until is not null and v_settings.global_cooldown_until > v_now then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'provider_quota',
      'message', 'AI Assistance has reached its current free usage limit. Please try again later.'
    );
  end if;

  select coalesce(sum(request_count), 0)
  into v_global_used
  from public.ai_usage_daily
  where usage_date = v_today;

  if v_global_used >= v_settings.daily_global_limit then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'global_limit',
      'global_used', v_global_used,
      'global_limit', v_settings.daily_global_limit,
      'message', 'AI Assistance has reached its current free usage limit. Please try again later.'
    );
  end if;

  select request_count
  into v_user_used
  from public.ai_usage_daily
  where usage_date = v_today
    and user_id = p_user_id;

  v_user_used := coalesce(v_user_used, 0);

  if v_user_used >= v_settings.daily_user_limit then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'user_limit',
      'user_used', v_user_used,
      'user_limit', v_settings.daily_user_limit,
      'user_remaining', 0,
      'message', format('You have used all %s free AI questions for today. Your quota resets tomorrow.', v_settings.daily_user_limit)
    );
  end if;

  insert into public.ai_usage_daily (usage_date, user_id, request_count, last_request_at)
  values (v_today, p_user_id, 1, v_now)
  on conflict (usage_date, user_id) do update
  set
    request_count = public.ai_usage_daily.request_count + 1,
    last_request_at = v_now
  returning request_count into v_new_user_used;

  return jsonb_build_object(
    'allowed', true,
    'reason', 'ok',
    'user_used', v_new_user_used,
    'user_limit', v_settings.daily_user_limit,
    'user_remaining', greatest(0, v_settings.daily_user_limit - v_new_user_used),
    'global_used', v_global_used + 1,
    'global_limit', v_settings.daily_global_limit,
    'max_input_words', v_settings.max_input_words,
    'max_output_tokens', v_settings.max_output_tokens,
    'vision_enabled', v_settings.vision_enabled
  );
end;
$$;

-- 5. Refund Helper on Non-Quota Upstream Failure & Usage Metrics Recorder (Server-Only)
create or replace function public.refund_ai_quota(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (timezone('Asia/Kolkata', timezone('utc'::text, now())))::date;
begin
  if p_user_id is null then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('bb_ai_quota_global'));

  update public.ai_usage_daily
  set request_count = greatest(0, request_count - 1)
  where usage_date = v_today
    and user_id = p_user_id;
end;
$$;

create or replace function public.record_ai_usage_metrics(
  p_user_id uuid,
  p_tokens_in integer,
  p_tokens_out integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (timezone('Asia/Kolkata', timezone('utc'::text, now())))::date;
begin
  if p_user_id is null then
    return;
  end if;

  update public.ai_usage_daily
  set
    approx_tokens_in = approx_tokens_in + greatest(0, coalesce(p_tokens_in, 0)),
    approx_tokens_out = approx_tokens_out + greatest(0, coalesce(p_tokens_out, 0))
  where usage_date = v_today
    and user_id = p_user_id;
end;
$$;

create or replace function public.trip_ai_global_cooldown(
  p_minutes integer default 15,
  p_reason text default 'Gemini free-tier quota limit reached'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_mins integer := greatest(1, least(coalesce(p_minutes, 15), 1440));
begin
  update public.ai_settings
  set
    global_cooldown_until = greatest(coalesce(global_cooldown_until, v_now), v_now + make_interval(mins => v_mins)),
    last_quota_error_at = v_now,
    last_quota_error_message = left(coalesce(p_reason, 'Quota exhausted'), 240),
    updated_at = v_now
  where id = 'default';
end;
$$;

-- Restrict quota-mutating RPCs strictly to the backend service role
revoke all on function public.consume_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid) to service_role;

revoke all on function public.refund_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.refund_ai_quota(uuid) to service_role;

revoke all on function public.record_ai_usage_metrics(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.record_ai_usage_metrics(uuid, integer, integer) to service_role;

revoke all on function public.trip_ai_global_cooldown(integer, text) from public, anon, authenticated;
grant execute on function public.trip_ai_global_cooldown(integer, text) to service_role;

-- 6. Safe Authenticated Student Status Query
create or replace function public.get_my_ai_quota_status()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_user_id uuid := auth.uid();
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_today date := (timezone('Asia/Kolkata', v_now))::date;
  v_settings public.ai_settings%rowtype;
  v_user_used integer := 0;
  v_global_used integer := 0;
  v_cooldown_active boolean := false;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_settings
  from public.ai_settings
  where id = 'default';

  if not found then
    return jsonb_build_object(
      'is_enabled', true,
      'vision_enabled', false,
      'daily_user_limit', 3,
      'max_input_words', 300,
      'user_used', 0,
      'user_remaining', 3,
      'global_limit_reached', false,
      'cooldown_active', false
    );
  end if;

  select request_count
  into v_user_used
  from public.ai_usage_daily
  where usage_date = v_today
    and user_id = v_user_id;

  v_user_used := coalesce(v_user_used, 0);

  select coalesce(sum(request_count), 0)
  into v_global_used
  from public.ai_usage_daily
  where usage_date = v_today;

  v_cooldown_active := (v_settings.global_cooldown_until is not null and v_settings.global_cooldown_until > v_now);

  return jsonb_build_object(
    'is_enabled', v_settings.is_enabled,
    'vision_enabled', v_settings.vision_enabled,
    'daily_user_limit', v_settings.daily_user_limit,
    'max_input_words', v_settings.max_input_words,
    'user_used', v_user_used,
    'user_remaining', greatest(0, v_settings.daily_user_limit - v_user_used),
    'global_limit_reached', (v_global_used >= v_settings.daily_global_limit),
    'cooldown_active', v_cooldown_active
  );
end;
$$;

revoke all on function public.get_my_ai_quota_status() from public, anon;
grant execute on function public.get_my_ai_quota_status() to authenticated;

-- 7. Admin-Only Aggregate AI Usage Summary RPC
create or replace function public.get_admin_ai_usage_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_today date := (timezone('Asia/Kolkata', v_now))::date;
  v_settings public.ai_settings%rowtype;
  v_global_used integer := 0;
  v_active_students integer := 0;
  v_tokens_in integer := 0;
  v_tokens_out integer := 0;
  v_recent_days jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin privileges required.';
  end if;

  select * into v_settings
  from public.ai_settings
  where id = 'default';

  select
    coalesce(sum(request_count), 0),
    count(*) filter (where request_count > 0),
    coalesce(sum(approx_tokens_in), 0),
    coalesce(sum(approx_tokens_out), 0)
  into v_global_used, v_active_students, v_tokens_in, v_tokens_out
  from public.ai_usage_daily
  where usage_date = v_today;

  select coalesce(jsonb_agg(day_row order by day_row->>'usage_date' desc), '[]'::jsonb)
  into v_recent_days
  from (
    select jsonb_build_object(
      'usage_date', usage_date,
      'requests', coalesce(sum(request_count), 0),
      'students', count(*) filter (where request_count > 0),
      'tokens_in', coalesce(sum(approx_tokens_in), 0),
      'tokens_out', coalesce(sum(approx_tokens_out), 0)
    ) as day_row
    from public.ai_usage_daily
    where usage_date >= (v_today - interval '6 days')::date
    group by usage_date
  ) sub;

  return jsonb_build_object(
    'settings', case when v_settings.id is not null then jsonb_build_object(
      'is_enabled', v_settings.is_enabled,
      'vision_enabled', v_settings.vision_enabled,
      'daily_user_limit', v_settings.daily_user_limit,
      'daily_global_limit', v_settings.daily_global_limit,
      'max_input_words', v_settings.max_input_words,
      'max_output_tokens', v_settings.max_output_tokens,
      'global_cooldown_until', v_settings.global_cooldown_until,
      'last_quota_error_at', v_settings.last_quota_error_at,
      'last_quota_error_message', v_settings.last_quota_error_message,
      'updated_at', v_settings.updated_at
    ) else null end,
    'today', jsonb_build_object(
      'usage_date', v_today,
      'global_used', v_global_used,
      'active_students', v_active_students,
      'approx_tokens_in', v_tokens_in,
      'approx_tokens_out', v_tokens_out
    ),
    'recent_days', v_recent_days
  );
end;
$$;

revoke all on function public.get_admin_ai_usage_summary() from public, anon;
grant execute on function public.get_admin_ai_usage_summary() to authenticated;

-- ============================================================================
-- ROLLBACK SCRIPT (Manual only if reverting this migration):
-- drop function if exists public.get_admin_ai_usage_summary();
-- drop function if exists public.get_my_ai_quota_status();
-- drop function if exists public.trip_ai_global_cooldown(integer, text);
-- drop function if exists public.record_ai_usage_metrics(uuid, integer, integer);
-- drop function if exists public.refund_ai_quota(uuid);
-- drop function if exists public.consume_ai_quota(uuid);
-- drop table if exists public.ai_usage_daily;
-- drop table if exists public.ai_settings;
-- ============================================================================
