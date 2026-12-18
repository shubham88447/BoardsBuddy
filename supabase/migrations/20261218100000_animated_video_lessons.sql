-- ============================================================================
-- BoardsBuddy - Migration: Animated Video Lessons Module
-- Adds video_lessons, video_subtitles, video_transcripts, video_resources,
-- student_video_progress, video_analytics, user_entitlements, video_ai_prep,
-- strict RLS policies, atomic progress/analytics RPC, optional video-assets
-- bucket (<=20MB compressed clips), and registers the Animated Concepts tab.
-- Idempotent and safe to run in Supabase Dashboard -> SQL Editor.
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Premium Access / Entitlements Hook (Future-ready subscription enforcement)
create table if not exists public.user_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  plan_code text not null default 'plus',
  is_active boolean not null default true,
  expires_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (user_id, plan_code)
);

alter table public.user_entitlements enable row level security;

drop policy if exists "Users can view own entitlements or admin" on public.user_entitlements;
create policy "Users can view own entitlements or admin"
  on public.user_entitlements for select to authenticated
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "Admins manage user entitlements" on public.user_entitlements;
create policy "Admins manage user entitlements"
  on public.user_entitlements for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create or replace function public.has_premium_access(p_user_id uuid default auth.uid())
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select
    public.is_admin()
    or (
      p_user_id is not null
      and exists (
        select 1
        from public.user_entitlements ue
        where ue.user_id = p_user_id
          and ue.is_active = true
          and (ue.expires_at is null or ue.expires_at > timezone('utc'::text, now()))
      )
    );
$$;

revoke all on function public.has_premium_access(uuid) from public;
grant execute on function public.has_premium_access(uuid) to authenticated;

-- 2. Video Lessons Table
create table if not exists public.video_lessons (
  id uuid primary key default gen_random_uuid(),
  board_id uuid references public.boards(id) on delete cascade not null,
  class_id uuid references public.classes(id) on delete cascade not null,
  subject_id uuid references public.subjects(id) on delete cascade not null,
  chapter_id uuid references public.chapters(id) on delete cascade not null,
  title text not null check (char_length(trim(title)) between 2 and 200),
  description text,
  thumbnail_url text,
  video_url text,
  video_storage_bucket text,
  video_storage_path text,
  stream_type text not null default 'mp4' check (stream_type in ('mp4', 'webm', 'hls')),
  duration_seconds integer not null default 0 check (duration_seconds >= 0 and duration_seconds <= 14400),
  language text not null default 'English' check (char_length(trim(language)) between 2 and 40),
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  learning_objectives jsonb not null default '[]'::jsonb,
  key_formulas_definitions text,
  textbook_page_refs text,
  completion_threshold_pct integer not null default 90 check (completion_threshold_pct between 10 and 100),
  is_premium boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_video_lessons_lookup
  on public.video_lessons(board_id, class_id, subject_id, chapter_id, status);
create index if not exists idx_video_lessons_published_created
  on public.video_lessons(status, created_at desc);

alter table public.video_lessons enable row level security;
revoke all on public.video_lessons from public, anon;
grant select, insert, update, delete on public.video_lessons to authenticated;

drop policy if exists "Students can view accessible published video lessons" on public.video_lessons;
create policy "Students can view accessible published video lessons"
  on public.video_lessons for select to authenticated
  using (
    public.is_admin()
    or (
      status = 'published'
      and auth.uid() is not null
      and (not is_premium or public.has_premium_access(auth.uid()))
    )
  );

drop policy if exists "Admins manage video lessons" on public.video_lessons;
create policy "Admins manage video lessons"
  on public.video_lessons for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 3. Video Subtitles (WebVTT captions)
create table if not exists public.video_subtitles (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid references public.video_lessons(id) on delete cascade not null,
  srclang text not null default 'en' check (srclang ~ '^[a-z]{2,8}(-[a-zA-Z]{2,8})?$'),
  label text not null default 'English' check (char_length(trim(label)) between 1 and 60),
  vtt_content text,
  vtt_url text,
  is_default boolean not null default false,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (lesson_id, srclang)
);

create index if not exists idx_video_subtitles_lesson on public.video_subtitles(lesson_id);

alter table public.video_subtitles enable row level security;
revoke all on public.video_subtitles from public, anon;
grant select, insert, update, delete on public.video_subtitles to authenticated;

drop policy if exists "Students can view accessible video subtitles" on public.video_subtitles;
create policy "Students can view accessible video subtitles"
  on public.video_subtitles for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.video_lessons vl
      where vl.id = video_subtitles.lesson_id
        and vl.status = 'published'
        and auth.uid() is not null
        and (not vl.is_premium or public.has_premium_access(auth.uid()))
    )
  );

drop policy if exists "Admins manage video subtitles" on public.video_subtitles;
create policy "Admins manage video subtitles"
  on public.video_subtitles for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 4. Video Transcripts
create table if not exists public.video_transcripts (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid references public.video_lessons(id) on delete cascade not null unique,
  language text not null default 'English',
  transcript_text text not null default '',
  cues_json jsonb not null default '[]'::jsonb,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.video_transcripts enable row level security;
revoke all on public.video_transcripts from public, anon;
grant select, insert, update, delete on public.video_transcripts to authenticated;

drop policy if exists "Students can view accessible video transcripts" on public.video_transcripts;
create policy "Students can view accessible video transcripts"
  on public.video_transcripts for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.video_lessons vl
      where vl.id = video_transcripts.lesson_id
        and vl.status = 'published'
        and auth.uid() is not null
        and (not vl.is_premium or public.has_premium_access(auth.uid()))
    )
  );

drop policy if exists "Admins manage video transcripts" on public.video_transcripts;
create policy "Admins manage video transcripts"
  on public.video_transcripts for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 5. Related Study Resources & Quizzes Linked to Lessons
create table if not exists public.video_resources (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid references public.video_lessons(id) on delete cascade not null,
  link_type text not null check (link_type in ('notes', 'short_notes', 'pyq', 'pyq_solution', 'quiz', 'external')),
  resource_id uuid references public.resources(id) on delete set null,
  quiz_chapter_id uuid references public.chapters(id) on delete set null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  url text,
  display_order integer not null default 10,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_video_resources_lesson on public.video_resources(lesson_id, display_order);

alter table public.video_resources enable row level security;
revoke all on public.video_resources from public, anon;
grant select, insert, update, delete on public.video_resources to authenticated;

drop policy if exists "Students can view accessible video resources" on public.video_resources;
create policy "Students can view accessible video resources"
  on public.video_resources for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.video_lessons vl
      where vl.id = video_resources.lesson_id
        and vl.status = 'published'
        and auth.uid() is not null
        and (not vl.is_premium or public.has_premium_access(auth.uid()))
    )
  );

drop policy if exists "Admins manage video resources" on public.video_resources;
create policy "Admins manage video resources"
  on public.video_resources for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 6. Student Video Progress
create table if not exists public.student_video_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  lesson_id uuid references public.video_lessons(id) on delete cascade not null,
  last_position_sec integer not null default 0 check (last_position_sec >= 0),
  total_watched_sec integer not null default 0 check (total_watched_sec >= 0),
  watched_pct numeric(5,2) not null default 0 check (watched_pct >= 0 and watched_pct <= 100),
  is_completed boolean not null default false,
  manual_completed boolean not null default false,
  quiz_score numeric(5,2) check (quiz_score is null or (quiz_score >= 0 and quiz_score <= 100)),
  last_activity_at timestamp with time zone default timezone('utc'::text, now()) not null,
  completed_at timestamp with time zone,
  unique (user_id, lesson_id)
);

create index if not exists idx_student_video_progress_user
  on public.student_video_progress(user_id, last_activity_at desc);

alter table public.student_video_progress enable row level security;
revoke all on public.student_video_progress from public, anon;
grant select, insert, update, delete on public.student_video_progress to authenticated;

drop policy if exists "Users manage own video progress" on public.student_video_progress;
create policy "Users manage own video progress"
  on public.student_video_progress for all to authenticated
  using (auth.uid() = user_id or public.is_admin())
  with check (
    public.is_admin()
    or (
      auth.uid() = user_id
      and exists (
        select 1
        from public.video_lessons vl
        where vl.id = student_video_progress.lesson_id
          and vl.status = 'published'
          and (not vl.is_premium or public.has_premium_access(auth.uid()))
      )
    )
  );

-- 7. Video Analytics (Admin-readable, atomically updated by SECURITY DEFINER RPC)
create table if not exists public.video_analytics (
  lesson_id uuid primary key references public.video_lessons(id) on delete cascade,
  view_count bigint not null default 0 check (view_count >= 0),
  unique_viewers bigint not null default 0 check (unique_viewers >= 0),
  completion_count bigint not null default 0 check (completion_count >= 0),
  total_watch_seconds bigint not null default 0 check (total_watch_seconds >= 0),
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.video_analytics enable row level security;
revoke all on public.video_analytics from public, anon;
grant select on public.video_analytics to authenticated;

drop policy if exists "Admins can view video analytics" on public.video_analytics;
create policy "Admins can view video analytics"
  on public.video_analytics for select to authenticated
  using (public.is_admin());

-- 8. Admin-Only AI Production Prep Studio Table (Strictly isolated from students)
create table if not exists public.video_ai_prep (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid references public.video_lessons(id) on delete cascade,
  board_id uuid references public.boards(id) on delete set null,
  class_id uuid references public.classes(id) on delete set null,
  subject_id uuid references public.subjects(id) on delete set null,
  chapter_id uuid references public.chapters(id) on delete set null,
  topic text not null,
  language text not null default 'English',
  script_text text,
  storyboard_json jsonb not null default '[]'::jsonb,
  voiceover_cues_json jsonb not null default '[]'::jsonb,
  starter_vtt text,
  checklist_json jsonb not null default '[]'::jsonb,
  human_verified boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.video_ai_prep enable row level security;
revoke all on public.video_ai_prep from public, anon;
grant select, insert, update, delete on public.video_ai_prep to authenticated;

drop policy if exists "Admins manage video AI prep drafts" on public.video_ai_prep;
create policy "Admins manage video AI prep drafts"
  on public.video_ai_prep for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 9. Atomic Progress & Analytics Upsert RPC (prevents analytics tampering)
create or replace function public.save_student_video_progress(
  p_lesson_id uuid,
  p_last_position_sec integer default 0,
  p_delta_watched_sec integer default 0,
  p_watched_pct numeric default 0,
  p_manual_completed boolean default null,
  p_quiz_score numeric default null,
  p_is_new_view boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_lesson public.video_lessons%rowtype;
  v_existing public.student_video_progress%rowtype;
  v_found_existing boolean := false;
  v_was_completed boolean := false;
  v_now timestamp with time zone := timezone('utc'::text, now());
  v_pos integer := greatest(0, coalesce(p_last_position_sec, 0));
  v_delta integer := greatest(0, least(coalesce(p_delta_watched_sec, 0), 300));
  v_pct numeric(5,2) := greatest(0, least(coalesce(p_watched_pct, 0), 100));
  v_new_total integer;
  v_new_pct numeric(5,2);
  v_new_manual boolean;
  v_new_completed boolean;
  v_new_quiz numeric(5,2);
  v_completed_at timestamp with time zone;
  v_result public.student_video_progress%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required to track video progress.';
  end if;

  select * into v_lesson
  from public.video_lessons
  where id = p_lesson_id;

  if not found then
    raise exception 'Video lesson not found.';
  end if;

  if not public.is_admin() then
    if v_lesson.status <> 'published' or (v_lesson.is_premium and not public.has_premium_access(v_user_id)) then
      raise exception 'Unauthorized access to video lesson.';
    end if;
  end if;

  select * into v_existing
  from public.student_video_progress
  where user_id = v_user_id and lesson_id = p_lesson_id
  for update;

  v_found_existing := found;
  if v_found_existing then
    v_was_completed := coalesce(v_existing.is_completed, false);
    v_new_total := coalesce(v_existing.total_watched_sec, 0) + v_delta;
    v_new_pct := greatest(coalesce(v_existing.watched_pct, 0), v_pct);
    v_new_manual := coalesce(p_manual_completed, v_existing.manual_completed, false);
    v_new_quiz := coalesce(p_quiz_score, v_existing.quiz_score);
  else
    v_new_total := v_delta;
    v_new_pct := v_pct;
    v_new_manual := coalesce(p_manual_completed, false);
    v_new_quiz := p_quiz_score;
  end if;

  if p_manual_completed is false then
    -- Explicit manual unmark clears completion unless caller re-watches >= threshold
    v_new_completed := (v_pct >= coalesce(v_lesson.completion_threshold_pct, 90));
  else
    v_new_completed := v_new_manual or v_was_completed or (v_new_pct >= coalesce(v_lesson.completion_threshold_pct, 90));
  end if;

  if v_new_completed then
    v_completed_at := coalesce(v_existing.completed_at, v_now);
  else
    v_completed_at := null;
  end if;

  insert into public.student_video_progress (
    user_id, lesson_id, last_position_sec, total_watched_sec, watched_pct,
    is_completed, manual_completed, quiz_score, last_activity_at, completed_at
  )
  values (
    v_user_id, p_lesson_id, v_pos, v_new_total, v_new_pct,
    v_new_completed, v_new_manual, v_new_quiz, v_now, v_completed_at
  )
  on conflict (user_id, lesson_id) do update
  set
    last_position_sec = excluded.last_position_sec,
    total_watched_sec = excluded.total_watched_sec,
    watched_pct = excluded.watched_pct,
    is_completed = excluded.is_completed,
    manual_completed = excluded.manual_completed,
    quiz_score = excluded.quiz_score,
    last_activity_at = excluded.last_activity_at,
    completed_at = excluded.completed_at
  returning * into v_result;

  -- Maintain aggregate video analytics cleanly
  insert into public.video_analytics (
    lesson_id, view_count, unique_viewers, completion_count, total_watch_seconds, updated_at
  )
  values (
    p_lesson_id,
    case when p_is_new_view or not v_found_existing then 1 else 0 end,
    case when not v_found_existing then 1 else 0 end,
    case when v_new_completed and not v_was_completed then 1 else 0 end,
    v_delta,
    v_now
  )
  on conflict (lesson_id) do update
  set
    view_count = public.video_analytics.view_count + (case when p_is_new_view or not v_found_existing then 1 else 0 end),
    unique_viewers = public.video_analytics.unique_viewers + (case when not v_found_existing then 1 else 0 end),
    completion_count = greatest(0, public.video_analytics.completion_count + (
      case
        when v_new_completed and not v_was_completed then 1
        when not v_new_completed and v_was_completed then -1
        else 0
      end
    )),
    total_watch_seconds = public.video_analytics.total_watch_seconds + v_delta,
    updated_at = v_now;

  return to_jsonb(v_result);
end;
$$;

revoke all on function public.save_student_video_progress(uuid, integer, integer, numeric, boolean, numeric, boolean) from public, anon;
grant execute on function public.save_student_video_progress(uuid, integer, integer, numeric, boolean, numeric, boolean) to authenticated;

-- 10. Optional Private Bucket for Small Compressed Animated Video Clips (<= 20 MB)
--     Prefer externally hosted HTTPS/HLS CDN URLs for large libraries to conserve Supabase storage/bandwidth.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('video-assets', 'video-assets', false, 20971520, array['video/mp4', 'video/webm'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Authenticated students read accessible video assets" on storage.objects;
create policy "Authenticated students read accessible video assets"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'video-assets'
    and (
      public.is_admin()
      or exists (
        select 1
        from public.video_lessons vl
        where vl.status = 'published'
          and (not vl.is_premium or public.has_premium_access(auth.uid()))
          and (
            vl.video_storage_path = objects.name
            or right(split_part(coalesce(vl.video_url, ''), '?', 1), length(objects.name) + 1) = '/' || objects.name
          )
      )
    )
  );

drop policy if exists "Admins manage video assets" on storage.objects;
create policy "Admins manage video assets"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'video-assets' and public.is_admin());

drop policy if exists "Admins update video assets" on storage.objects;
create policy "Admins update video assets"
  on storage.objects for update to authenticated
  using (bucket_id = 'video-assets' and public.is_admin())
  with check (bucket_id = 'video-assets' and public.is_admin());

drop policy if exists "Admins delete video assets" on storage.objects;
create policy "Admins delete video assets"
  on storage.objects for delete to authenticated
  using (bucket_id = 'video-assets' and public.is_admin());

-- 11. Register "Animated Concepts" in study_tabs
insert into public.study_tabs (tab_key, label, icon_key, resource_type, target_url, is_built_in, is_visible, requires_auth, display_order)
values
  ('animated-concepts', 'Animated Concepts', 'video', null, 'pages/animated-concepts.html', true, true, true, 65)
on conflict (tab_key) do update
set
  label = excluded.label,
  icon_key = excluded.icon_key,
  target_url = excluded.target_url,
  is_built_in = true,
  display_order = excluded.display_order;
