-- ============================================================================
-- BoardsBuddy - Comprehensive Live Security & Schema Synchronization Migration
-- Run once in Supabase Dashboard -> SQL Editor (idempotent & non-destructive).
-- Fixes:
--   1. Drops ALL legacy/unknown SELECT policies on public.resources & storage.objects
--      that allowed unauthenticated anon reads of PYQs/Notes/Solutions.
--   2. Preserves unauthenticated access ONLY for published Textbooks (even those
--      currently stored in study-materials/uploads/... via resource-verified match),
--      while locking ALL PYQs, Notes, Short Notes, Solutions, and Drafts.
--   3. Ensures quiz_bookmarks table & get_user_bookmarked_quiz_items RPC exist.
--   4. Hardens storage buckets (study-materials private, public-materials public,
--      size limits & MIME allowlists) and backfills storage_bucket/storage_path.
-- ============================================================================

create extension if not exists "uuid-ossp";

-- 1. Provision & harden storage buckets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('public-materials', 'public-materials', true, 26214400, array['application/pdf']),
  ('study-materials', 'study-materials', false, 26214400, array['application/pdf']),
  ('chapter-thumbnails', 'chapter-thumbnails', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Ensure storage_bucket & storage_path columns + backfill exist on public.resources
alter table public.resources
  add column if not exists storage_bucket text,
  add column if not exists storage_path text;

create index if not exists idx_resources_storage_bucket_path
  on public.resources(storage_bucket, storage_path);

update public.resources
set
  storage_bucket = coalesce(
    storage_bucket,
    case
      when file_url ~ '/storage/v1/object/(?:public|authenticated|sign)/([^/]+)/([^?#]+)' then
        (regexp_match(file_url, '/storage/v1/object/(?:public|authenticated|sign)/([^/]+)/([^?#]+)'))[1]
      when file_url ~ '^(public-materials|study-materials|chapter-thumbnails)/(.+)$' then
        (regexp_match(file_url, '^(public-materials|study-materials|chapter-thumbnails)/(.+)$'))[1]
      else null
    end
  ),
  storage_path = coalesce(
    storage_path,
    case
      when file_url ~ '/storage/v1/object/(?:public|authenticated|sign)/([^/]+)/([^?#]+)' then
        (regexp_match(file_url, '/storage/v1/object/(?:public|authenticated|sign)/([^/]+)/([^?#]+)'))[2]
      when file_url ~ '^(public-materials|study-materials|chapter-thumbnails)/(.+)$' then
        (regexp_match(file_url, '^(public-materials|study-materials|chapter-thumbnails)/(.+)$'))[2]
      else null
    end
  )
where file_url is not null
  and (storage_bucket is null or storage_path is null);

update public.resources
set file_url = storage_bucket || '/' || storage_path
where storage_bucket = 'study-materials'
  and storage_path is not null
  and type <> 'textbook'
  and file_url like '%/storage/v1/object/public/%';

-- 3. Dynamically drop EVERY legacy policy on public.resources & recreate strict RLS
alter table public.resources enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'resources'
  loop
    execute format('drop policy if exists %I on public.resources', pol.policyname);
  end loop;
end $$;

create policy "Public can view published textbooks"
  on public.resources for select to public
  using (is_published = true and type = 'textbook');

create policy "Authenticated users can view all published resources"
  on public.resources for select to authenticated
  using (is_published = true);

create policy "Admins can view all resources"
  on public.resources for select to authenticated
  using (public.is_admin());

create policy "Admin can insert resources"
  on public.resources for insert to authenticated
  with check (public.is_admin());

create policy "Admin can update resources"
  on public.resources for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admin can delete resources"
  on public.resources for delete to authenticated
  using (public.is_admin());

-- 4. Dynamically drop legacy/unknown storage.objects policies touching BoardsBuddy buckets
do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and (
        coalesce(qual, '') ~* '(study-materials|public-materials|chapter-thumbnails|textbooks|pyqs)'
        or coalesce(with_check, '') ~* '(study-materials|public-materials|chapter-thumbnails|textbooks|pyqs)'
        or policyname ~* '(study|material|textbook|pyq|thumbnail|public)'
      )
  loop
    execute format('drop policy if exists %I on storage.objects', pol.policyname);
  end loop;
end $$;

-- 4a. Public buckets (public-materials & chapter-thumbnails)
create policy "Public read access for public-materials and thumbnails"
  on storage.objects for select to public
  using (bucket_id in ('public-materials', 'chapter-thumbnails'));

-- 4b. Resource-verified public read ONLY for published textbook files still in study-materials.
--     Prevents unauthenticated anon access to PYQs/Notes/Solutions even if stored under textbooks/!
create policy "Public read access for published textbook objects in legacy bucket"
  on storage.objects for select to public
  using (
    bucket_id = 'study-materials'
    and exists (
      select 1
      from public.resources r
      where r.is_published = true
        and r.type = 'textbook'
        and (
          r.storage_path = objects.name
          or right(split_part(coalesce(r.file_url, ''), '?', 1), length(objects.name) + 1) = '/' || objects.name
        )
    )
  );

-- 4c. Authenticated student read access ONLY to published resources in private study-materials (or Admin)
create policy "Authenticated users can read private study materials"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'study-materials'
    and (
      public.is_admin()
      or exists (
        select 1
        from public.resources r
        where r.is_published = true
          and (
            r.storage_path = objects.name
            or right(split_part(coalesce(r.file_url, ''), '?', 1), length(objects.name) + 1) = '/' || objects.name
          )
      )
    )
  );

-- 4d. Strictly admin-only upload, update, and delete permissions across all study buckets
create policy "Admins can upload study assets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('public-materials', 'study-materials', 'chapter-thumbnails')
    and public.is_admin()
  );

create policy "Admins can update study assets"
  on storage.objects for update to authenticated
  using (
    bucket_id in ('public-materials', 'study-materials', 'chapter-thumbnails')
    and public.is_admin()
  )
  with check (
    bucket_id in ('public-materials', 'study-materials', 'chapter-thumbnails')
    and public.is_admin()
  );

create policy "Admins can delete study assets"
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('public-materials', 'study-materials', 'chapter-thumbnails')
    and public.is_admin()
  );

-- 5. Ensure quiz_bookmarks table & get_user_bookmarked_quiz_items RPC exist (idempotent)
create table if not exists public.quiz_bookmarks (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  bookmark_type text not null check (bookmark_type in ('quiz', 'question')),
  title text,
  board_id uuid references public.boards(id) on delete cascade,
  class_id uuid references public.classes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  chapter_ids uuid[] default '{}',
  difficulty text default 'mixed',
  question_count integer default 5,
  question_id uuid references public.quiz_questions(id) on delete cascade,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_quiz_bookmarks_user
  on public.quiz_bookmarks(user_id, created_at desc);

create unique index if not exists idx_quiz_bookmarks_unique_question
  on public.quiz_bookmarks(user_id, question_id)
  where question_id is not null;

alter table public.quiz_bookmarks enable row level security;

drop policy if exists "Users can manage own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can manage own quiz bookmarks"
  on public.quiz_bookmarks for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.get_user_bookmarked_quiz_items()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_user_id uuid := auth.uid();
  v_items jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', qb.id,
      'bookmark_type', qb.bookmark_type,
      'title', qb.title,
      'board_id', qb.board_id,
      'class_id', qb.class_id,
      'subject_id', qb.subject_id,
      'subject_name', s.name,
      'board_name', b.name,
      'class_name', c.name,
      'chapter_ids', qb.chapter_ids,
      'difficulty', qb.difficulty,
      'question_count', qb.question_count,
      'question_id', qb.question_id,
      'created_at', qb.created_at,
      'question', case
        when qb.bookmark_type = 'question' and q.id is not null then
          jsonb_build_object(
            'id', q.id,
            'chapter_id', q.chapter_id,
            'chapter_number', ch.chapter_number,
            'chapter_title', ch.title,
            'question_text', q.question_text,
            'option_a', q.option_a,
            'option_b', q.option_b,
            'option_c', q.option_c,
            'option_d', q.option_d,
            'difficulty', q.difficulty,
            'correct_option', case
              when exists (
                select 1
                from public.quiz_attempts a
                where a.user_id = v_user_id
                  and a.submitted_at is not null
                  and q.id = any(a.question_ids)
              ) then q.correct_option
              else null
            end,
            'explanation', case
              when exists (
                select 1
                from public.quiz_attempts a
                where a.user_id = v_user_id
                  and a.submitted_at is not null
                  and q.id = any(a.question_ids)
              ) then q.explanation
              else null
            end
          )
        else null
      end
    )
    order by qb.created_at desc
  ), '[]'::jsonb)
  into v_items
  from public.quiz_bookmarks qb
  left join public.boards b on b.id = qb.board_id
  left join public.classes c on c.id = qb.class_id
  left join public.subjects s on s.id = qb.subject_id
  left join public.quiz_questions q on q.id = qb.question_id and q.status = 'published'
  left join public.chapters ch on ch.id = q.chapter_id
  where qb.user_id = v_user_id;

  return v_items;
end;
$$;

grant execute on function public.get_user_bookmarked_quiz_items() to authenticated;

-- 6. Revoke anon execute on quiz attempt RPCs if present
do $$
begin
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'start_quiz_attempt') then
    execute 'revoke all on function public.start_quiz_attempt(uuid, uuid, uuid, uuid[], integer, text, uuid[]) from public, anon';
    execute 'grant execute on function public.start_quiz_attempt(uuid, uuid, uuid, uuid[], integer, text, uuid[]) to authenticated';
  end if;
exception when others then
  -- Ignore signature mismatch without failing the rest of the migration
  null;
end $$;
