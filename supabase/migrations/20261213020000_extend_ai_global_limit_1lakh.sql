-- ============================================================================
-- BoardsBuddy - Migration: Extend AI Global Daily Limit to 1,00,000 (1 Lakh)
-- Run once in Supabase Dashboard -> SQL Editor (idempotent & non-destructive).
-- Allows raising daily_global_limit up to 100000 for high-RPD free models
-- (e.g. Gemma 4 14.4K RPD) or future tiers without altering existing rows.
-- ============================================================================

do $$
declare
  v_con record;
begin
  if to_regclass('public.ai_settings') is null then
    raise notice 'public.ai_settings does not exist yet; run 20261213000000_ai_assistant_limits.sql first.';
    return;
  end if;

  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.ai_settings'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%daily_global_limit%'
  loop
    execute format('alter table public.ai_settings drop constraint if exists %I', v_con.conname);
  end loop;

  alter table public.ai_settings
    add constraint ai_settings_daily_global_limit_check
    check (daily_global_limit between 1 and 100000);
end;
$$;
