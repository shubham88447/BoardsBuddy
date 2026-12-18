-- ============================================================================
-- BoardsBuddy - Migration: Post-Audit RLS & Profile Mass-Assignment Hardening
-- Safe and idempotent to run in Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. Restrict authenticated reads on textbook_chapter_extracts strictly to
--    extracts whose parent resource is a published textbook (or admin).
do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'textbook_chapter_extracts'
  ) then
    execute 'drop policy if exists "Authenticated users can read textbook extracts" on public.textbook_chapter_extracts';
    execute 'drop policy if exists "Authenticated users can read published textbook extracts" on public.textbook_chapter_extracts';
    execute $pol$
      create policy "Authenticated users can read published textbook extracts"
        on public.textbook_chapter_extracts for select to authenticated
        using (
          public.is_admin()
          or exists (
            select 1
            from public.resources r
            where r.id = textbook_chapter_extracts.resource_id
              and r.is_published = true
              and r.type = 'textbook'
          )
        )
    $pol$;
  end if;
end $$;

-- 2. Prevent non-admin users from spoofing profiles.email via direct PostgREST updates
create or replace function public.protect_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_jwt_email text := nullif(trim(coalesce(auth.jwt()->>'email', '')), '');
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.email is distinct from old.email then
      if v_jwt_email is not null and lower(trim(coalesce(new.email, ''))) = lower(v_jwt_email) then
        new.email := v_jwt_email;
      else
        new.email := old.email;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_email on public.profiles;
create trigger trg_protect_profile_email
  before update on public.profiles
  for each row
  execute function public.protect_profile_email();
