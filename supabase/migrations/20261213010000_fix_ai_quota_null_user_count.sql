-- ============================================================================
-- BoardsBuddy - Migration Fix: Ensure zero-row PL/pgSQL SELECT INTO sets 0
-- Fixes new student accounts seeing 0 / N quota before their first question.
-- Idempotent & non-destructive. Run once in Supabase Dashboard -> SQL Editor.
-- ============================================================================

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

  -- Zero rows in PL/pgSQL SELECT INTO assigns NULL, so normalize explicitly to 0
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

revoke all on function public.consume_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid) to service_role;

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

  -- Zero rows in PL/pgSQL SELECT INTO assigns NULL, so normalize explicitly to 0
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
