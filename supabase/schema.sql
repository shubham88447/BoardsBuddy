-- ============================================================================
-- BoardsBuddy - Complete Database Schema & Seed Data
-- Target Database: Supabase PostgreSQL
-- ============================================================================

-- 1. Enable Required Extensions
create extension if not exists "uuid-ossp";

-- 2. Clean Existing Tables (if re-running setup)
drop table if exists public.video_ai_prep cascade;
drop table if exists public.video_analytics cascade;
drop table if exists public.student_video_progress cascade;
drop table if exists public.video_resources cascade;
drop table if exists public.video_transcripts cascade;
drop table if exists public.video_subtitles cascade;
drop table if exists public.video_lessons cascade;
drop table if exists public.user_entitlements cascade;
drop table if exists public.textbook_chapter_extracts cascade;
drop table if exists public.ai_usage_daily cascade;
drop table if exists public.ai_settings cascade;
drop table if exists public.study_tabs cascade;
drop table if exists public.contact_messages cascade;
drop table if exists public.quiz_bookmarks cascade;
drop table if exists public.quiz_responses cascade;
drop table if exists public.quiz_attempts cascade;
drop table if exists public.quiz_questions cascade;
drop table if exists public.bookmarks cascade;
drop table if exists public.student_progress cascade;
drop table if exists public.resources cascade;
drop table if exists public.chapters cascade;
drop table if exists public.subjects cascade;
drop table if exists public.classes cascade;
drop table if exists public.boards cascade;
drop table if exists public.user_roles cascade;
drop table if exists public.profiles cascade;

-- ============================================================================
-- 3. Core Tables
-- ============================================================================

-- A. Profiles (User Account Details)
create table public.profiles (
  id uuid references auth.users(id) on delete cascade primary key,
  email text,
  full_name text not null,
  avatar_url text,
  selected_board text default 'Maharashtra State Board',
  selected_class text default 'Class 10',
  selected_board_id uuid,
  selected_class_id uuid,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- B. User Roles (Explicit Role Management)
create table public.user_roles (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  role text not null check (role in ('admin', 'student')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (user_id, role)
);

-- C. Boards Table
create table public.boards (
  id uuid default uuid_generate_v4() primary key,
  name text not null unique,
  code text not null unique,
  description text,
  is_active boolean default true,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- D. Classes Table
create table public.classes (
  id uuid default uuid_generate_v4() primary key,
  board_id uuid references public.boards(id) on delete cascade not null,
  name text not null,
  code text not null,
  is_active boolean default true,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (board_id, code)
);

-- E. Subjects Table
create table public.subjects (
  id uuid default uuid_generate_v4() primary key,
  board_id uuid references public.boards(id) on delete cascade not null,
  class_id uuid references public.classes(id) on delete cascade not null,
  name text not null,
  code text not null,
  icon text default 'book',
  color text default '#4f46e5',
  description text,
  is_active boolean default true,
  display_order integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (class_id, code)
);

-- F. Chapters Table
create table public.chapters (
  id uuid default uuid_generate_v4() primary key,
  subject_id uuid references public.subjects(id) on delete cascade not null,
  chapter_number integer not null,
  title text not null,
  description text,
  thumbnail_url text,
  is_active boolean default true,
  display_order integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (subject_id, chapter_number)
);

-- G. Resources Table (TextBooks, Notes, Short Notes, PYQs, Chapterwise PYQs, Solutions)
create table public.resources (
  id uuid default uuid_generate_v4() primary key,
  type text not null check (type ~ '^[a-z0-9_]{2,48}$'),
  board_id uuid references public.boards(id) on delete cascade not null,
  class_id uuid references public.classes(id) on delete cascade not null,
  subject_id uuid references public.subjects(id) on delete cascade not null,
  chapter_id uuid references public.chapters(id) on delete cascade,
  title text not null,
  description text,
  file_url text,
  storage_bucket text,
  storage_path text,
  external_url text,
  content_text text,
  year integer,
  marks integer,
  topic text,
  is_published boolean default false,
  allow_download boolean default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- H. Bookmarks Table
create table public.bookmarks (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  resource_id uuid references public.resources(id) on delete cascade not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (user_id, resource_id)
);

-- I. Student Progress Table
create table public.student_progress (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  chapter_id uuid references public.chapters(id) on delete cascade not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  last_accessed_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (user_id, chapter_id)
);

-- J. Quiz Questions Table (Admin-managed MCQ bank)
create table public.quiz_questions (
  id uuid default uuid_generate_v4() primary key,
  board_id uuid references public.boards(id) on delete cascade not null,
  class_id uuid references public.classes(id) on delete cascade not null,
  subject_id uuid references public.subjects(id) on delete cascade not null,
  chapter_id uuid references public.chapters(id) on delete cascade not null,
  question_text text not null,
  option_a text not null,
  option_b text not null,
  option_c text not null,
  option_d text not null,
  correct_option text not null check (correct_option in ('A', 'B', 'C', 'D')),
  explanation text,
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- K. Quiz Attempts Table
create table public.quiz_attempts (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete cascade,
  guest_token uuid,
  board_id uuid references public.boards(id) on delete cascade not null,
  class_id uuid references public.classes(id) on delete cascade not null,
  subject_id uuid references public.subjects(id) on delete cascade not null,
  selected_chapter_ids uuid[] not null,
  difficulty text not null default 'mixed' check (difficulty in ('easy', 'medium', 'hard', 'mixed')),
  question_ids uuid[] not null default '{}',
  question_count integer not null check (question_count > 0),
  correct_count integer not null default 0,
  incorrect_count integer not null default 0,
  unanswered_count integer not null default 0,
  score integer not null default 0,
  percentage numeric(5,2) not null default 0,
  started_at timestamp with time zone default timezone('utc'::text, now()) not null,
  submitted_at timestamp with time zone
);

-- L. Quiz Responses Table
create table public.quiz_responses (
  id uuid default uuid_generate_v4() primary key,
  attempt_id uuid references public.quiz_attempts(id) on delete cascade not null,
  question_id uuid references public.quiz_questions(id) on delete cascade not null,
  selected_option text check (selected_option in ('A', 'B', 'C', 'D') or selected_option is null),
  is_correct boolean not null default false,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (attempt_id, question_id)
);

-- M. Quiz & Question Bookmarks Table
create table public.quiz_bookmarks (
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

-- N. Contact Messages Table
create table public.contact_messages (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 120),
  email text not null check (char_length(trim(email)) between 3 and 254),
  topic text not null check (char_length(trim(topic)) between 1 and 120),
  board_class_context text,
  message text not null check (char_length(trim(message)) between 5 and 5000),
  status text not null default 'new' check (status in ('new', 'reviewed', 'resolved')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- O. Study Navigation Tabs (Admin-configurable visible/hidden & custom tabs)
create table public.study_tabs (
  id uuid default uuid_generate_v4() primary key,
  tab_key text not null unique check (tab_key ~ '^[a-z0-9-]{2,48}$'),
  label text not null,
  icon_key text not null default 'file',
  resource_type text check (resource_type is null or resource_type ~ '^[a-z0-9_]{2,48}$'),
  target_url text,
  is_built_in boolean not null default false,
  is_visible boolean not null default true,
  requires_auth boolean not null default true,
  display_order integer not null default 100,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- P. AI Study Assistant Configuration & Usage Tables (Zero-PII daily counters)
create table public.ai_settings (
  id text primary key default 'default' check (id = 'default'),
  is_enabled boolean not null default true,
  vision_enabled boolean not null default false,
  daily_user_limit integer not null default 3 check (daily_user_limit between 1 and 50),
  daily_global_limit integer not null default 30 check (daily_global_limit between 1 and 100000),
  max_input_words integer not null default 300 check (max_input_words between 50 and 1000),
  max_output_tokens integer not null default 700 check (max_output_tokens between 128 and 4096),
  global_cooldown_until timestamp with time zone,
  last_quota_error_at timestamp with time zone,
  last_quota_error_message text,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table public.ai_usage_daily (
  usage_date date not null default (timezone('Asia/Kolkata', now()))::date,
  user_id uuid references auth.users(id) on delete cascade not null,
  request_count integer not null default 0 check (request_count >= 0),
  approx_tokens_in integer not null default 0 check (approx_tokens_in >= 0),
  approx_tokens_out integer not null default 0 check (approx_tokens_out >= 0),
  last_request_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (usage_date, user_id)
);

-- Q. Official Textbook Knowledge Grounding Extracts
create table public.textbook_chapter_extracts (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid references public.resources(id) on delete cascade unique not null,
  board_id uuid references public.boards(id) on delete cascade,
  class_id uuid references public.classes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  chapter_id uuid references public.chapters(id) on delete cascade,
  chapter_title text,
  subject_name text,
  pages_json jsonb not null default '[]'::jsonb,
  total_pages integer not null default 0,
  extracted_chars integer not null default 0,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- R. Animated Video Lessons & Entitlements
create table public.user_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  plan_code text not null default 'plus',
  is_active boolean not null default true,
  expires_at timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (user_id, plan_code)
);

create table public.video_lessons (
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

create table public.video_subtitles (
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

create table public.video_transcripts (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid references public.video_lessons(id) on delete cascade not null unique,
  language text not null default 'English',
  transcript_text text not null default '',
  cues_json jsonb not null default '[]'::jsonb,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table public.video_resources (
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

create table public.student_video_progress (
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

create table public.video_analytics (
  lesson_id uuid primary key references public.video_lessons(id) on delete cascade,
  view_count bigint not null default 0 check (view_count >= 0),
  unique_viewers bigint not null default 0 check (unique_viewers >= 0),
  completion_count bigint not null default 0 check (completion_count >= 0),
  total_watch_seconds bigint not null default 0 check (total_watch_seconds >= 0),
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table public.video_ai_prep (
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
-- ============================================================================
create index idx_classes_board on public.classes(board_id);
create index idx_subjects_class on public.subjects(class_id);
create index idx_chapters_subject on public.chapters(subject_id);
create index idx_resources_lookup on public.resources(type, subject_id, chapter_id, is_published);
create index idx_resources_year on public.resources(year);
create index idx_user_roles_user on public.user_roles(user_id);
create index idx_bookmarks_user on public.bookmarks(user_id);
create index idx_student_progress_user on public.student_progress(user_id);
create index idx_quiz_questions_lookup on public.quiz_questions(board_id, class_id, subject_id, chapter_id, status, difficulty);
create index idx_quiz_questions_chapter_status on public.quiz_questions(chapter_id, status);
create index idx_quiz_attempts_user on public.quiz_attempts(user_id, submitted_at desc);
create index idx_quiz_attempts_user_started on public.quiz_attempts(user_id, started_at desc);
create index idx_quiz_responses_attempt on public.quiz_responses(attempt_id);
create index idx_ai_usage_daily_user_date on public.ai_usage_daily(user_id, usage_date desc);
create index idx_textbook_extracts_chapter on public.textbook_chapter_extracts(chapter_id);
create index idx_textbook_extracts_subject on public.textbook_chapter_extracts(subject_id);
create index idx_video_lessons_lookup on public.video_lessons(board_id, class_id, subject_id, chapter_id, status);
create index idx_video_lessons_published_created on public.video_lessons(status, created_at desc);
create index idx_video_subtitles_lesson on public.video_subtitles(lesson_id);
create index idx_video_resources_lesson on public.video_resources(lesson_id, display_order);
create index idx_student_video_progress_user on public.student_video_progress(user_id, last_activity_at desc);

-- ============================================================================
-- 5. Helper Functions & Triggers
-- ============================================================================

-- Security Definer function to safely check if caller is an admin
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = auth.uid()
      and role = 'admin'
  );
$$;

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

-- Trigger to automatically create profile and default student role on user sign-up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_full_name text;
  v_avatar_url text;
begin
  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    split_part(coalesce(new.email, 'student'), '@', 1)
  );

  v_avatar_url := coalesce(
    nullif(trim(new.raw_user_meta_data->>'avatar_url'), ''),
    nullif(trim(new.raw_user_meta_data->>'picture'), '')
  );

  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    v_full_name,
    v_avatar_url
  )
  on conflict (id) do update set
    email = coalesce(excluded.email, public.profiles.email),
    full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
    avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
    updated_at = timezone('utc'::text, now());

  insert into public.user_roles (user_id, role)
  values (new.id, 'student')
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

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

-- Quiz Attempt Rate Limiting Trigger (uses quiz_attempts.started_at)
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

-- ============================================================================
-- 6. Row Level Security (RLS) Policies
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.boards enable row level security;
alter table public.classes enable row level security;
alter table public.subjects enable row level security;
alter table public.chapters enable row level security;
alter table public.resources enable row level security;
alter table public.bookmarks enable row level security;
alter table public.student_progress enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.quiz_responses enable row level security;
alter table public.quiz_bookmarks enable row level security;
alter table public.contact_messages enable row level security;
alter table public.study_tabs enable row level security;
alter table public.ai_settings enable row level security;
alter table public.ai_usage_daily enable row level security;
alter table public.textbook_chapter_extracts enable row level security;

-- Profiles Policies
create policy "Users can view own profile or admin can view all"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- User Roles Policies (Only admins can view/manage roles, students can view own role)
create policy "Users can view own role or admin can view all"
  on public.user_roles for select
  using (auth.uid() = user_id or public.is_admin());

create policy "Only admin can insert user roles"
  on public.user_roles for insert
  with check (public.is_admin());

create policy "Only admin can update user roles"
  on public.user_roles for update
  using (public.is_admin());

create policy "Only admin can delete user roles"
  on public.user_roles for delete
  using (public.is_admin());

-- Boards Policies (Anyone can view active boards; only admin can modify)
create policy "Anyone can view active boards"
  on public.boards for select
  using (is_active = true or public.is_admin());

create policy "Admin can insert boards"
  on public.boards for insert with check (public.is_admin());

create policy "Admin can update boards"
  on public.boards for update using (public.is_admin());

create policy "Admin can delete boards"
  on public.boards for delete using (public.is_admin());

-- Classes Policies
create policy "Anyone can view active classes"
  on public.classes for select
  using (is_active = true or public.is_admin());

create policy "Admin can insert classes"
  on public.classes for insert with check (public.is_admin());

create policy "Admin can update classes"
  on public.classes for update using (public.is_admin());

create policy "Admin can delete classes"
  on public.classes for delete using (public.is_admin());

-- Subjects Policies
create policy "Anyone can view active subjects"
  on public.subjects for select
  using (is_active = true or public.is_admin());

create policy "Admin can insert subjects"
  on public.subjects for insert with check (public.is_admin());

create policy "Admin can update subjects"
  on public.subjects for update using (public.is_admin());

create policy "Admin can delete subjects"
  on public.subjects for delete using (public.is_admin());

-- Chapters Policies
create policy "Anyone can view active chapters"
  on public.chapters for select
  using (is_active = true or public.is_admin());

create policy "Admin can insert chapters"
  on public.chapters for insert with check (public.is_admin());

create policy "Admin can update chapters"
  on public.chapters for update using (public.is_admin());

create policy "Admin can delete chapters"
  on public.chapters for delete using (public.is_admin());

-- Resources Policies
-- 1. Unauthenticated public can only view published textbooks
create policy "Public can view published textbooks"
  on public.resources for select
  using (
    is_published = true 
    and type = 'textbook'
  );

-- 2. Authenticated students can view all published resources (notes, short notes, pyqs, solutions)
create policy "Authenticated users can view all published resources"
  on public.resources for select
  to authenticated
  using (
    is_published = true
  );

-- 3. Admins can view all resources
create policy "Admins can view all resources"
  on public.resources for select
  using (
    public.is_admin()
  );

create policy "Admin can insert resources"
  on public.resources for insert with check (public.is_admin());

create policy "Admin can update resources"
  on public.resources for update using (public.is_admin());

create policy "Admin can delete resources"
  on public.resources for delete using (public.is_admin());

-- Bookmarks Policies
create policy "Users can manage own bookmarks"
  on public.bookmarks for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Student Progress Policies
create policy "Users can manage own progress"
  on public.student_progress for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Quiz Questions Policies (Admin-only direct table access; students use safe RPCs)
create policy "Admin can view all quiz questions"
  on public.quiz_questions for select
  using (public.is_admin());

create policy "Admin can insert quiz questions"
  on public.quiz_questions for insert
  with check (public.is_admin());

create policy "Admin can update quiz questions"
  on public.quiz_questions for update
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admin can delete quiz questions"
  on public.quiz_questions for delete
  using (public.is_admin());

-- Quiz Attempts Policies (Students can read own attempts; writes handled by trusted RPCs)
create policy "Users can view own quiz attempts"
  on public.quiz_attempts for select
  using ((auth.uid() is not null and auth.uid() = user_id) or public.is_admin());

create policy "Admin can delete quiz attempts"
  on public.quiz_attempts for delete
  using (public.is_admin());

-- Quiz Responses Policies
create policy "Users can view own quiz responses"
  on public.quiz_responses for select
  using (
    public.is_admin()
    or exists (
      select 1
      from public.quiz_attempts a
      where a.id = attempt_id
        and a.user_id is not null
        and a.user_id = auth.uid()
        and a.submitted_at is not null
    )
  );

-- Quiz Bookmarks Policies
create policy "Users can manage own quiz bookmarks"
  on public.quiz_bookmarks for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Contact Messages Policies (Anyone can insert; only admins can view/manage)
create policy "Anyone can submit contact messages"
  on public.contact_messages for insert
  with check (
    status = 'new'
    and (user_id is null or auth.uid() = user_id)
  );

create policy "Admin can view contact messages"
  on public.contact_messages for select
  using (public.is_admin());

create policy "Admin can update contact messages"
  on public.contact_messages for update
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admin can delete contact messages"
  on public.contact_messages for delete
  using (public.is_admin());

-- Study Tabs Policies
create policy "Public can view visible study tabs"
  on public.study_tabs for select to public
  using (is_visible = true);

create policy "Admins can view all study tabs"
  on public.study_tabs for select to authenticated
  using (public.is_admin());

create policy "Admin can insert study tabs"
  on public.study_tabs for insert to authenticated
  with check (public.is_admin());

create policy "Admin can update study tabs"
  on public.study_tabs for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admin can delete custom study tabs"
  on public.study_tabs for delete to authenticated
  using (public.is_admin() and is_built_in = false);

-- AI Assistant Settings & Usage Policies
revoke all on public.ai_settings from public, anon;
grant select, update on public.ai_settings to authenticated;

revoke all on public.ai_usage_daily from public, anon;
revoke insert, update, delete on public.ai_usage_daily from authenticated;
grant select on public.ai_usage_daily to authenticated;

create policy "Authenticated users can view ai_settings"
  on public.ai_settings for select to authenticated
  using (true);

create policy "Admins can update ai_settings"
  on public.ai_settings for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Users can view own ai_usage_daily"
  on public.ai_usage_daily for select to authenticated
  using (auth.uid() = user_id);

create policy "Admins can view all ai_usage_daily"
  on public.ai_usage_daily for select to authenticated
  using (public.is_admin());

-- Textbook Chapter Extracts Policies
revoke all on public.textbook_chapter_extracts from public, anon;
grant select, insert, update, delete on public.textbook_chapter_extracts to authenticated;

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
  );

create policy "Admins can insert textbook extracts"
  on public.textbook_chapter_extracts for insert to authenticated
  with check (public.is_admin());

create policy "Admins can update textbook extracts"
  on public.textbook_chapter_extracts for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "Admins can delete textbook extracts"
  on public.textbook_chapter_extracts for delete to authenticated
  using (public.is_admin());

insert into public.ai_settings (id, is_enabled, vision_enabled, daily_user_limit, daily_global_limit, max_input_words, max_output_tokens)
values ('default', true, false, 3, 30, 300, 700)
on conflict (id) do nothing;

insert into public.study_tabs (tab_key, label, icon_key, resource_type, target_url, is_built_in, is_visible, requires_auth, display_order)
values
  ('textbooks', 'TextBooks', 'book', 'textbook', 'pages/textbooks.html', true, true, false, 10),
  ('notes', 'Notes', 'notes', 'notes', 'pages/notes.html', true, true, true, 20),
  ('short-notes', 'Short Notes', 'bolt', 'short_notes', 'pages/short-notes.html', true, true, true, 30),
  ('pyqs', 'PYQs', 'calendar', 'pyq', 'pages/pyqs.html', true, true, true, 40),
  ('chapterwise-pyqs', 'Chapterwise PYQs', 'list', 'chapterwise_pyq', 'pages/chapterwise-pyqs.html', true, true, true, 50),
  ('pyq-solutions', 'PYQ Solutions', 'check', 'pyq_solution', 'pages/pyq-solutions.html', true, true, true, 60),
  ('animated-concepts', 'Animated Concepts', 'video', null, 'pages/animated-concepts.html', true, true, true, 65),
  ('quiz', 'Quiz', 'quiz', null, 'pages/quiz.html', true, true, true, 70),
  ('bookmarks', 'Bookmarks', 'bookmark', null, 'pages/bookmarks.html', true, true, true, 80)
on conflict (tab_key) do nothing;

-- Animated Video Lessons & Entitlements RLS
alter table public.user_entitlements enable row level security;
create policy "Users can view own entitlements or admin"
  on public.user_entitlements for select to authenticated
  using (auth.uid() = user_id or public.is_admin());
create policy "Admins manage user entitlements"
  on public.user_entitlements for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

alter table public.video_lessons enable row level security;
revoke all on public.video_lessons from public, anon;
grant select, insert, update, delete on public.video_lessons to authenticated;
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
create policy "Admins manage video lessons"
  on public.video_lessons for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

alter table public.video_subtitles enable row level security;
revoke all on public.video_subtitles from public, anon;
grant select, insert, update, delete on public.video_subtitles to authenticated;
create policy "Students can view accessible video subtitles"
  on public.video_subtitles for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.video_lessons vl
      where vl.id = video_subtitles.lesson_id
        and vl.status = 'published'
        and auth.uid() is not null
        and (not vl.is_premium or public.has_premium_access(auth.uid()))
    )
  );
create policy "Admins manage video subtitles"
  on public.video_subtitles for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

alter table public.video_transcripts enable row level security;
revoke all on public.video_transcripts from public, anon;
grant select, insert, update, delete on public.video_transcripts to authenticated;
create policy "Students can view accessible video transcripts"
  on public.video_transcripts for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.video_lessons vl
      where vl.id = video_transcripts.lesson_id
        and vl.status = 'published'
        and auth.uid() is not null
        and (not vl.is_premium or public.has_premium_access(auth.uid()))
    )
  );
create policy "Admins manage video transcripts"
  on public.video_transcripts for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

alter table public.video_resources enable row level security;
revoke all on public.video_resources from public, anon;
grant select, insert, update, delete on public.video_resources to authenticated;
create policy "Students can view accessible video resources"
  on public.video_resources for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.video_lessons vl
      where vl.id = video_resources.lesson_id
        and vl.status = 'published'
        and auth.uid() is not null
        and (not vl.is_premium or public.has_premium_access(auth.uid()))
    )
  );
create policy "Admins manage video resources"
  on public.video_resources for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

alter table public.student_video_progress enable row level security;
revoke all on public.student_video_progress from public, anon;
grant select, insert, update, delete on public.student_video_progress to authenticated;
create policy "Users manage own video progress"
  on public.student_video_progress for all to authenticated
  using (auth.uid() = user_id or public.is_admin())
  with check (
    public.is_admin()
    or (
      auth.uid() = user_id
      and exists (
        select 1 from public.video_lessons vl
        where vl.id = student_video_progress.lesson_id
          and vl.status = 'published'
          and (not vl.is_premium or public.has_premium_access(auth.uid()))
      )
    )
  );

alter table public.video_analytics enable row level security;
revoke all on public.video_analytics from public, anon;
grant select on public.video_analytics to authenticated;
create policy "Admins can view video analytics"
  on public.video_analytics for select to authenticated
  using (public.is_admin());

alter table public.video_ai_prep enable row level security;
revoke all on public.video_ai_prep from public, anon;
grant select, insert, update, delete on public.video_ai_prep to authenticated;
create policy "Admins manage video AI prep drafts"
  on public.video_ai_prep for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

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
  select * into v_lesson from public.video_lessons where id = p_lesson_id;
  if not found then
    raise exception 'Video lesson not found.';
  end if;
  if not public.is_admin() then
    if v_lesson.status <> 'published' or (v_lesson.is_premium and not public.has_premium_access(v_user_id)) then
      raise exception 'Unauthorized access to video lesson.';
    end if;
  end if;
  select * into v_existing from public.student_video_progress where user_id = v_user_id and lesson_id = p_lesson_id for update;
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
    v_new_completed := (v_pct >= coalesce(v_lesson.completion_threshold_pct, 90));
  else
    v_new_completed := v_new_manual or v_was_completed or (v_new_pct >= coalesce(v_lesson.completion_threshold_pct, 90));
  end if;
  v_completed_at := case when v_new_completed then coalesce(v_existing.completed_at, v_now) else null end;
  insert into public.student_video_progress (
    user_id, lesson_id, last_position_sec, total_watched_sec, watched_pct,
    is_completed, manual_completed, quiz_score, last_activity_at, completed_at
  )
  values (
    v_user_id, p_lesson_id, v_pos, v_new_total, v_new_pct,
    v_new_completed, v_new_manual, v_new_quiz, v_now, v_completed_at
  )
  on conflict (user_id, lesson_id) do update set
    last_position_sec = excluded.last_position_sec,
    total_watched_sec = excluded.total_watched_sec,
    watched_pct = excluded.watched_pct,
    is_completed = excluded.is_completed,
    manual_completed = excluded.manual_completed,
    quiz_score = excluded.quiz_score,
    last_activity_at = excluded.last_activity_at,
    completed_at = excluded.completed_at
  returning * into v_result;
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
  on conflict (lesson_id) do update set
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

-- Quiz Server-Side RPC Functions (SECURITY DEFINER)
create or replace function public.get_chapter_quiz_counts(
  p_subject_id uuid,
  p_difficulty text default 'mixed'
)
returns table (
  chapter_id uuid,
  question_count bigint
)
language sql
security definer
set search_path = public
stable
as $$
  select q.chapter_id, count(*)::bigint as question_count
  from public.quiz_questions q
  join public.boards b on b.id = q.board_id and b.is_active = true
  join public.classes c on c.id = q.class_id and c.is_active = true
  join public.subjects s on s.id = q.subject_id and s.is_active = true
  join public.chapters ch on ch.id = q.chapter_id and ch.is_active = true
  where q.subject_id = p_subject_id
    and q.status = 'published'
    and (coalesce(p_difficulty, 'mixed') = 'mixed' or q.difficulty = p_difficulty)
  group by q.chapter_id;
$$;

create or replace function public.get_published_quiz_count(
  p_board_id uuid,
  p_class_id uuid,
  p_subject_id uuid,
  p_chapter_ids uuid[],
  p_difficulty text default 'mixed'
)
returns integer
language sql
security definer
set search_path = public
stable
as $$
  select count(*)::integer
  from public.quiz_questions q
  join public.boards b on b.id = q.board_id and b.is_active = true
  join public.classes c on c.id = q.class_id and c.is_active = true
  join public.subjects s on s.id = q.subject_id and s.is_active = true
  join public.chapters ch on ch.id = q.chapter_id and ch.is_active = true
  where q.board_id = p_board_id
    and q.class_id = p_class_id
    and q.subject_id = p_subject_id
    and q.chapter_id = any(coalesce(p_chapter_ids, '{}'))
    and q.status = 'published'
    and (coalesce(p_difficulty, 'mixed') = 'mixed' or q.difficulty = p_difficulty);
$$;

create or replace function public.start_quiz_attempt(
  p_board_id uuid,
  p_class_id uuid,
  p_subject_id uuid,
  p_chapter_ids uuid[],
  p_question_count integer,
  p_difficulty text default 'mixed',
  p_retry_question_ids uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_guest_token uuid := null;
  v_attempt_id uuid;
  v_difficulty text := lower(coalesce(nullif(trim(p_difficulty), ''), 'mixed'));
  v_requested integer := coalesce(p_question_count, 5);
  v_question_ids uuid[];
  v_questions jsonb;
  v_actual_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required to start a quiz.';
  end if;

  if v_difficulty not in ('easy', 'medium', 'hard', 'mixed') then
    raise exception 'Invalid difficulty filter.';
  end if;

  if v_requested < 1 or v_requested > 1000 then
    raise exception 'Question count must be between 1 and 1000.';
  end if;

  if not exists (
    select 1
    from public.boards b
    join public.classes c on c.board_id = b.id
    join public.subjects s on s.class_id = c.id and s.board_id = b.id
    where b.id = p_board_id and b.is_active = true
      and c.id = p_class_id and c.is_active = true
      and s.id = p_subject_id and s.is_active = true
  ) then
    raise exception 'Selected board, class, or subject is inactive or invalid.';
  end if;

  if p_retry_question_ids is not null and array_length(p_retry_question_ids, 1) > 0 then
    select array_agg(sub.id), jsonb_agg(sub.q_obj)
    into v_question_ids, v_questions
    from (
      select
        q.id,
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
          'difficulty', q.difficulty
        ) as q_obj
      from public.quiz_questions q
      join public.chapters ch on ch.id = q.chapter_id and ch.is_active = true
      where q.id = any(p_retry_question_ids)
        and q.board_id = p_board_id
        and q.class_id = p_class_id
        and q.subject_id = p_subject_id
        and q.status = 'published'
      order by random()
    ) sub;
  else
    if p_chapter_ids is null or array_length(p_chapter_ids, 1) is null then
      raise exception 'Please select at least one chapter.';
    end if;

    select array_agg(sub.id), jsonb_agg(sub.q_obj)
    into v_question_ids, v_questions
    from (
      select
        q.id,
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
          'difficulty', q.difficulty
        ) as q_obj
      from public.quiz_questions q
      join public.chapters ch on ch.id = q.chapter_id and ch.is_active = true
      where q.board_id = p_board_id
        and q.class_id = p_class_id
        and q.subject_id = p_subject_id
        and q.chapter_id = any(p_chapter_ids)
        and q.status = 'published'
        and (v_difficulty = 'mixed' or q.difficulty = v_difficulty)
      order by random()
      limit v_requested
    ) sub;
  end if;

  v_actual_count := coalesce(array_length(v_question_ids, 1), 0);

  if v_actual_count = 0 then
    raise exception 'No published questions are available for the selected chapters.';
  end if;

  if (p_retry_question_ids is null or array_length(p_retry_question_ids, 1) is null) and v_actual_count < v_requested then
    raise exception 'Only % published question(s) available for the selected chapters, fewer than the requested %.', v_actual_count, v_requested;
  end if;

  if v_user_id is null then
    v_guest_token := uuid_generate_v4();
  end if;

  insert into public.quiz_attempts (
    user_id,
    guest_token,
    board_id,
    class_id,
    subject_id,
    selected_chapter_ids,
    difficulty,
    question_ids,
    question_count
  )
  values (
    v_user_id,
    v_guest_token,
    p_board_id,
    p_class_id,
    p_subject_id,
    coalesce(p_chapter_ids, '{}'),
    v_difficulty,
    v_question_ids,
    v_actual_count
  )
  returning id into v_attempt_id;

  return jsonb_build_object(
    'attempt_id', v_attempt_id,
    'guest_token', v_guest_token,
    'question_count', v_actual_count,
    'questions', coalesce(v_questions, '[]'::jsonb)
  );
end;
$$;

create or replace function public.submit_quiz_attempt(
  p_attempt_id uuid,
  p_answers jsonb,
  p_guest_token uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_attempt public.quiz_attempts%rowtype;
  v_qid uuid;
  v_q public.quiz_questions%rowtype;
  v_ch_num integer;
  v_ch_title text;
  v_selected text;
  v_is_correct boolean;
  v_total integer := 0;
  v_correct integer := 0;
  v_incorrect integer := 0;
  v_unanswered integer := 0;
  v_percentage numeric(5,2) := 0;
  v_submitted_at timestamptz := timezone('utc'::text, now());
  v_results jsonb := '[]'::jsonb;
  v_ans_map jsonb := '{}'::jsonb;
  v_elem jsonb;
begin
  select * into v_attempt
  from public.quiz_attempts
  where id = p_attempt_id
  for update;

  if not found then
    raise exception 'Quiz attempt not found.';
  end if;

  if v_attempt.user_id is not null then
    if v_user_id is null or v_attempt.user_id <> v_user_id then
      raise exception 'Unauthorized: cannot submit another student''s quiz attempt.';
    end if;
  else
    if p_guest_token is null or v_attempt.guest_token is distinct from p_guest_token then
      raise exception 'Unauthorized: invalid quiz session token.';
    end if;
  end if;

  if v_attempt.submitted_at is not null then
    raise exception 'This quiz attempt has already been submitted.';
  end if;

  if jsonb_typeof(coalesce(p_answers, '[]'::jsonb)) = 'array' then
    for v_elem in select * from jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
    loop
      if (v_elem->>'question_id') is not null then
        v_ans_map := v_ans_map || jsonb_build_object(
          v_elem->>'question_id',
          upper(nullif(trim(coalesce(v_elem->>'selected_option', '')), ''))
        );
      end if;
    end loop;
  end if;

  foreach v_qid in array v_attempt.question_ids
  loop
    select * into v_q
    from public.quiz_questions
    where id = v_qid and status = 'published';

    if not found then
      continue;
    end if;

    select ch.chapter_number, ch.title
    into v_ch_num, v_ch_title
    from public.chapters ch
    where ch.id = v_q.chapter_id;

    v_total := v_total + 1;
    v_selected := v_ans_map->>(v_qid::text);

    if v_selected is not null and v_selected not in ('A', 'B', 'C', 'D') then
      v_selected := null;
    end if;

    if v_selected is null then
      v_unanswered := v_unanswered + 1;
      v_is_correct := false;
    elsif v_selected = v_q.correct_option then
      v_correct := v_correct + 1;
      v_is_correct := true;
    else
      v_incorrect := v_incorrect + 1;
      v_is_correct := false;
    end if;

    if v_attempt.user_id is not null then
      insert into public.quiz_responses (attempt_id, question_id, selected_option, is_correct)
      values (v_attempt.id, v_q.id, v_selected, v_is_correct)
      on conflict (attempt_id, question_id) do nothing;
    end if;

    v_results := v_results || jsonb_build_array(
      jsonb_build_object(
        'question_id', v_q.id,
        'chapter_id', v_q.chapter_id,
        'chapter_number', v_ch_num,
        'chapter_title', v_ch_title,
        'question_text', v_q.question_text,
        'option_a', v_q.option_a,
        'option_b', v_q.option_b,
        'option_c', v_q.option_c,
        'option_d', v_q.option_d,
        'selected_option', v_selected,
        'correct_option', v_q.correct_option,
        'is_correct', v_is_correct,
        'explanation', v_q.explanation,
        'difficulty', v_q.difficulty
      )
    );
  end loop;

  if v_total > 0 then
    v_percentage := round((v_correct::numeric / v_total::numeric) * 100.0, 2);
  end if;

  if v_attempt.user_id is not null then
    update public.quiz_attempts
    set
      question_count = v_total,
      correct_count = v_correct,
      incorrect_count = v_incorrect,
      unanswered_count = v_unanswered,
      score = v_correct,
      percentage = v_percentage,
      submitted_at = v_submitted_at
    where id = v_attempt.id;
  else
    delete from public.quiz_attempts where id = v_attempt.id;
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'stored', (v_attempt.user_id is not null),
    'total_questions', v_total,
    'correct_count', v_correct,
    'incorrect_count', v_incorrect,
    'unanswered_count', v_unanswered,
    'score', v_correct,
    'percentage', v_percentage,
    'submitted_at', v_submitted_at,
    'results', v_results
  );
end;
$$;

create or replace function public.get_quiz_attempt_review(
  p_attempt_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_user_id uuid := auth.uid();
  v_attempt public.quiz_attempts%rowtype;
  v_results jsonb;
  v_subject_name text;
begin
  select * into v_attempt
  from public.quiz_attempts
  where id = p_attempt_id;

  if not found then
    raise exception 'Quiz attempt not found.';
  end if;

  if not public.is_admin() then
    if v_user_id is null or v_attempt.user_id is distinct from v_user_id then
      raise exception 'Unauthorized: cannot view another student''s quiz results.';
    end if;
  end if;

  if v_attempt.submitted_at is null then
    raise exception 'This quiz attempt has not been submitted yet.';
  end if;

  select s.name into v_subject_name
  from public.subjects s
  where s.id = v_attempt.subject_id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'question_id', q.id,
      'chapter_id', q.chapter_id,
      'chapter_number', ch.chapter_number,
      'chapter_title', ch.title,
      'question_text', q.question_text,
      'option_a', q.option_a,
      'option_b', q.option_b,
      'option_c', q.option_c,
      'option_d', q.option_d,
      'selected_option', r.selected_option,
      'correct_option', q.correct_option,
      'is_correct', r.is_correct,
      'explanation', q.explanation,
      'difficulty', q.difficulty
    )
    order by ord.idx
  ), '[]'::jsonb)
  into v_results
  from unnest(v_attempt.question_ids) with ordinality as ord(qid, idx)
  join public.quiz_questions q on q.id = ord.qid
  left join public.chapters ch on ch.id = q.chapter_id
  left join public.quiz_responses r on r.attempt_id = v_attempt.id and r.question_id = q.id;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'board_id', v_attempt.board_id,
    'class_id', v_attempt.class_id,
    'subject_id', v_attempt.subject_id,
    'subject_name', v_subject_name,
    'selected_chapter_ids', v_attempt.selected_chapter_ids,
    'difficulty', v_attempt.difficulty,
    'total_questions', v_attempt.question_count,
    'correct_count', v_attempt.correct_count,
    'incorrect_count', v_attempt.incorrect_count,
    'unanswered_count', v_attempt.unanswered_count,
    'score', v_attempt.score,
    'percentage', v_attempt.percentage,
    'started_at', v_attempt.started_at,
    'submitted_at', v_attempt.submitted_at,
    'results', v_results
  );
end;
$$;

grant execute on function public.get_chapter_quiz_counts(uuid, text) to authenticated;
grant execute on function public.get_published_quiz_count(uuid, uuid, uuid, uuid[], text) to authenticated;
grant execute on function public.start_quiz_attempt(uuid, uuid, uuid, uuid[], integer, text, uuid[]) to authenticated;
grant execute on function public.submit_quiz_attempt(uuid, jsonb, uuid) to authenticated;
grant execute on function public.get_quiz_attempt_review(uuid) to authenticated;

-- AI Study Assistant Atomic Quota & Summary RPCs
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

revoke all on function public.consume_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid) to service_role;

revoke all on function public.refund_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.refund_ai_quota(uuid) to service_role;

revoke all on function public.record_ai_usage_metrics(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.record_ai_usage_metrics(uuid, integer, integer) to service_role;

revoke all on function public.trip_ai_global_cooldown(integer, text) from public, anon, authenticated;
grant execute on function public.trip_ai_global_cooldown(integer, text) to service_role;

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

  select coalesce(request_count, 0)
  into v_user_used
  from public.ai_usage_daily
  where usage_date = v_today
    and user_id = v_user_id;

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
-- 7. Supabase Storage Setup (Run in SQL editor or create via dashboard)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('public-materials', 'public-materials', true, 26214400, array['application/pdf']),
  ('study-materials', 'study-materials', false, 26214400, array['application/pdf']),
  ('chapter-thumbnails', 'chapter-thumbnails', true, 5242880, array['image/png', 'image/jpeg', 'image/webp']),
  ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp']),
  ('video-assets', 'video-assets', false, 20971520, array['video/mp4', 'video/webm'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Storage Policies
drop policy if exists "Public Access for Study Materials" on storage.objects;
drop policy if exists "Public read access for textbooks, pyqs and thumbnails" on storage.objects;
drop policy if exists "Public read access for textbooks and thumbnails" on storage.objects;
drop policy if exists "Public read access for public-materials and thumbnails" on storage.objects;
drop policy if exists "Legacy public read access for existing textbook objects" on storage.objects;
drop policy if exists "Authenticated users can read private study materials" on storage.objects;
drop policy if exists "Admin Upload to Study Materials" on storage.objects;
drop policy if exists "Admin Delete from Study Materials" on storage.objects;
drop policy if exists "Admins can upload study assets" on storage.objects;
drop policy if exists "Admins can update study assets" on storage.objects;
drop policy if exists "Admins can delete study assets" on storage.objects;
drop policy if exists "Public read access for student avatars" on storage.objects;
drop policy if exists "Students can upload own avatar" on storage.objects;
drop policy if exists "Students can update own avatar" on storage.objects;
drop policy if exists "Students can delete own avatar" on storage.objects;

create policy "Public read access for public-materials and thumbnails"
  on storage.objects for select to public
  using (bucket_id in ('public-materials', 'chapter-thumbnails', 'avatars'));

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

create policy "Public read access for student avatars"
  on storage.objects for select to public
  using (bucket_id = 'avatars');

create policy "Students can upload own avatar"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Students can update own avatar"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Students can delete own avatar"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================================
-- 8. Seed Data: Maharashtra State Board, Class 10 (Maths & Science)
-- ============================================================================

-- Boards
insert into public.boards (id, name, code, description, is_active)
values
  ('11111111-1111-1111-1111-111111111111', 'Maharashtra State Board', 'MSBSHSE', 'Maharashtra State Board of Secondary and Higher Secondary Education (SSC)', true),
  ('22222222-2222-2222-2222-222222222222', 'CBSE', 'CBSE', 'Central Board of Secondary Education (Coming Soon)', false)
on conflict (name) do nothing;

-- Classes
insert into public.classes (id, board_id, name, code, is_active)
values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Class 10 (SSC)', '10', true),
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'Class 9', '9', false)
on conflict (board_id, code) do nothing;

-- Subjects
insert into public.subjects (id, board_id, class_id, name, code, icon, color, description, is_active, display_order)
values
  ('a1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'Mathematics Part 1 (Algebra)', 'MATH1', 'calculator', '#4f46e5', 'Linear Equations, Quadratic Equations, Arithmetic Progression, Financial Planning, Probability & Statistics.', true, 1),
  ('a2222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'Mathematics Part 2 (Geometry)', 'MATH2', 'shapes', '#0891b2', 'Similarity, Pythagoras Theorem, Circle, Geometric Constructions, Coordinate Geometry, Trigonometry, Mensuration.', true, 2),
  ('a3333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'Science & Technology Part 1', 'SCI1', 'atom', '#2563eb', 'Physics and Chemistry: Gravitation, Periodic Classification, Chemical Reactions, Electric Current, Heat, Lenses.', true, 3),
  ('a4444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'Science & Technology Part 2', 'SCI2', 'dna', '#059669', 'Biology and Environmental Science: Heredity and Evolution, Life Processes, Environmental Management, Biotechnology.', true, 4)
on conflict (class_id, code) do nothing;

-- Chapters: Mathematics Part 1 (Algebra)
insert into public.chapters (id, subject_id, chapter_number, title, description, display_order)
values
  ('c1010000-0000-0000-0000-000000000001', 'a1111111-1111-1111-1111-111111111111', 1, 'Linear Equations in Two Variables', 'Simultaneous equations, Graphical method, Cramer''s rule, and applications.', 1),
  ('c1010000-0000-0000-0000-000000000002', 'a1111111-1111-1111-1111-111111111111', 2, 'Quadratic Equations', 'Standard form, Factorization, Completing square, Formula method, Nature of roots.', 2),
  ('c1010000-0000-0000-0000-000000000003', 'a1111111-1111-1111-1111-111111111111', 3, 'Arithmetic Progression', 'Sequence, nth term of an A.P., Sum of first n terms, Word problems.', 3),
  ('c1010000-0000-0000-0000-000000000004', 'a1111111-1111-1111-1111-111111111111', 4, 'Financial Planning', 'GST, CGST, SGST, Tax invoice, Share market, Mutual funds, SIP.', 4),
  ('c1010000-0000-0000-0000-000000000005', 'a1111111-1111-1111-1111-111111111111', 5, 'Probability', 'Random experiments, Sample space, Events, Probability of an event.', 5),
  ('c1010000-0000-0000-0000-000000000006', 'a1111111-1111-1111-1111-111111111111', 6, 'Statistics', 'Measures of central tendency (Mean, Median, Mode), Histogram, Frequency polygon, Pie diagram.', 6)
on conflict (subject_id, chapter_number) do nothing;

-- Chapters: Mathematics Part 2 (Geometry)
insert into public.chapters (id, subject_id, chapter_number, title, description, display_order)
values
  ('c2010000-0000-0000-0000-000000000001', 'a2222222-2222-2222-2222-222222222222', 1, 'Similarity', 'Ratio of areas of two triangles, Basic Proportionality Theorem, Tests of similarity.', 1),
  ('c2010000-0000-0000-0000-000000000002', 'a2222222-2222-2222-2222-222222222222', 2, 'Pythagoras Theorem', 'Geometric mean theorem, Pythagoras theorem proof and converse, Apollonius theorem.', 2),
  ('c2010000-0000-0000-0000-000000000003', 'a2222222-2222-2222-2222-222222222222', 3, 'Circle', 'Tangent theorem, Inscribed angle theorem, Cyclic quadrilateral, Tangent-secant theorem.', 3),
  ('c2010000-0000-0000-0000-000000000004', 'a2222222-2222-2222-2222-222222222222', 4, 'Geometric Constructions', 'Construction of similar triangles, Construction of tangents to a circle.', 4),
  ('c2010000-0000-0000-0000-000000000005', 'a2222222-2222-2222-2222-222222222222', 5, 'Coordinate Geometry', 'Distance formula, Section formula, Midpoint formula, Slope of a line.', 5),
  ('c2010000-0000-0000-0000-000000000006', 'a2222222-2222-2222-2222-222222222222', 6, 'Trigonometry', 'Trigonometric ratios, Identities, Heights and Distances with angle of elevation and depression.', 6),
  ('c2010000-0000-0000-0000-000000000007', 'a2222222-2222-2222-2222-222222222222', 7, 'Mensuration', 'Area and volume of cylinder, cone, sphere, frustum, sector of circle.', 7)
on conflict (subject_id, chapter_number) do nothing;

-- Chapters: Science & Technology Part 1
insert into public.chapters (id, subject_id, chapter_number, title, description, display_order)
values
  ('c3010000-0000-0000-0000-000000000001', 'a3333333-3333-3333-3333-333333333333', 1, 'Gravitation', 'Kepler''s laws, Newton''s universal law of gravitation, Acceleration due to gravity (g), Free fall, Escape velocity.', 1),
  ('c3010000-0000-0000-0000-000000000002', 'a3333333-3333-3333-3333-333333333333', 2, 'Periodic Classification of Elements', 'Dobereiner''s Triads, Newlands'' Octaves, Mendeleev''s Periodic Table, Modern Periodic Table, Periodic trends.', 2),
  ('c3010000-0000-0000-0000-000000000003', 'a3333333-3333-3333-3333-333333333333', 3, 'Chemical Reactions and Equations', 'Types of chemical reactions, Balancing equations, Oxidation and reduction, Corrosion and rancidity.', 3),
  ('c3010000-0000-0000-0000-000000000004', 'a3333333-3333-3333-3333-333333333333', 4, 'Effects of Electric Current', 'Heating effect, Joule''s law, Magnetic effect, Right hand thumb rule, Fleming''s rules, Electric motor & generator.', 4),
  ('c3010000-0000-0000-0000-000000000005', 'a3333333-3333-3333-3333-333333333333', 5, 'Heat', 'Latent heat, Anomalous behavior of water, Dew point, Humidity, Specific heat capacity, Calorimeter.', 5),
  ('c3010000-0000-0000-0000-000000000006', 'a3333333-3333-3333-3333-333333333333', 6, 'Refraction of Light', 'Laws of refraction, Refractive index, Total internal reflection, Mirage, Twinkling of stars, Dispersion.', 6),
  ('c3010000-0000-0000-0000-000000000007', 'a3333333-3333-3333-3333-333333333333', 7, 'Lenses', 'Convex & concave lenses, Ray diagrams, Lens formula, Magnification, Power of lens, Human eye & defects.', 7),
  ('c3010000-0000-0000-0000-000000000008', 'a3333333-3333-3333-3333-333333333333', 8, 'Metallurgy', 'Physical & chemical properties of metals/non-metals, Reactivity series, Extraction of metals, Corrosion prevention.', 8),
  ('c3010000-0000-0000-0000-000000000009', 'a3333333-3333-3333-3333-333333333333', 9, 'Carbon Compounds', 'Covalent bonds, Hydrocarbons, Functional groups, Homologous series, Nomenclature, Reactions of ethanol & ethanoic acid.', 9),
  ('c3010000-0000-0000-0000-000000000010', 'a3333333-3333-3333-3333-333333333333', 10, 'Space Missions', 'Artificial satellites, Satellite orbits, Satellite launch vehicles, Space missions to Moon, Mars, Space debris.', 10)
on conflict (subject_id, chapter_number) do nothing;

-- Chapters: Science & Technology Part 2
insert into public.chapters (id, subject_id, chapter_number, title, description, display_order)
values
  ('c4010000-0000-0000-0000-000000000001', 'a4444444-4444-4444-4444-444444444444', 1, 'Heredity and Evolution', 'Transcription, Translation, Translocation, Evolution, Evidences of evolution, Darwin''s & Lamarckism theory, Human evolution.', 1),
  ('c4010000-0000-0000-0000-000000000002', 'a4444444-4444-4444-4444-444444444444', 2, 'Life Processes in Living Organisms Part 1', 'Cellular respiration (Glycolysis, Krebs cycle, ETC), Energy from nutrients, Cell division (Mitosis & Meiosis).', 2),
  ('c4010000-0000-0000-0000-000000000003', 'a4444444-4444-4444-4444-444444444444', 3, 'Life Processes in Living Organisms Part 2', 'Asexual & sexual reproduction, Human reproductive system, Menstrual cycle, Reproductive health, Population explosion.', 3),
  ('c4010000-0000-0000-0000-000000000004', 'a4444444-4444-4444-4444-444444444444', 4, 'Environmental Management', 'Ecosystem, Environmental conservation & biodiversity, Hotspots, Sacred groves, Disaster management.', 4),
  ('c4010000-0000-0000-0000-000000000005', 'a4444444-4444-4444-4444-444444444444', 5, 'Towards Green Energy', 'Energy generation from thermal, nuclear, solar, hydro, and wind; Environmental problems and green solutions.', 5)
on conflict (subject_id, chapter_number) do nothing;

-- Sample Resources: Textbooks
insert into public.resources (type, board_id, class_id, subject_id, title, description, file_url, is_published, allow_download)
values
  ('textbook', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'Mathematics Part 1 (Algebra) - Official Textbook', 'Maharashtra State Bureau of Textbook Production and Curriculum Research, Balbharati official Class 10 textbook.', 'https://cart.ebalbharati.in/BalBooks/ebooks/1003020101.pdf', true, true),
  ('textbook', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a2222222-2222-2222-2222-222222222222', 'Mathematics Part 2 (Geometry) - Official Textbook', 'Official Balbharati Class 10 Geometry textbook covering all 7 chapters with practice sets.', 'https://cart.ebalbharati.in/BalBooks/ebooks/1003020102.pdf', true, true),
  ('textbook', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a3333333-3333-3333-3333-333333333333', 'Science & Technology Part 1 - Official Textbook', 'Physics & Chemistry textbook by Balbharati covering 10 chapters, diagrams, and experiments.', 'https://cart.ebalbharati.in/BalBooks/ebooks/1003020103.pdf', true, true),
  ('textbook', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a4444444-4444-4444-4444-444444444444', 'Science & Technology Part 2 - Official Textbook', 'Biology & Environmental Management textbook by Balbharati with labeled figures and review questions.', 'https://cart.ebalbharati.in/BalBooks/ebooks/1003020104.pdf', true, true);

-- Sample Resources: Notes
insert into public.resources (type, board_id, class_id, subject_id, chapter_id, title, description, content_text, is_published, allow_download)
values
  ('notes', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'c1010000-0000-0000-0000-000000000001',
   'Comprehensive Notes: Linear Equations in Two Variables',
   'Detailed theoretical concepts, Cramer''s rule derivations, elimination method steps, and solved examples for Board Exams.',
   '# Chapter 1: Linear Equations in Two Variables\n\n## 1. Definition\nAn equation which contains two variables and the degree of each term containing variable is **one** is called a **Linear Equation in Two Variables**.\n\nGeneral Form:\n`ax + by + c = 0` where `a, b, c` are real numbers and `a ≠ 0, b ≠ 0` simultaneously.\n\n### Examples:\n- `4x + 3y = 12` is a linear equation in two variables.\n- `3x² - 7y = 13` is NOT a linear equation because the degree of x is 2.\n- `√2x - √5y = 16` is a linear equation in two variables.\n\n## 2. Methods of Solving Simultaneous Linear Equations\n\n### Method 1: Elimination by Equating Coefficients\n1. Multiply one or both equations so that coefficients of one variable become equal or opposite.\n2. Add or subtract to eliminate that variable.\n3. Solve for the remaining single variable.\n4. Substitute back into either original equation to find the second variable.\n\n### Method 2: Determinant Method (Cramer''s Rule)\nFor the system:\n`a₁x + b₁y = c₁`\n`a₂x + b₂y = c₂`\n\n1. Calculate Determinant `D = | a₁  b₁ | = (a₁b₂ - a₂b₁)`\n                       `| a₂  b₂ |`\n2. Calculate `Dx = | c₁  b₁ | = (c₁b₂ - c₂b₁)`\n                  `| c₂  b₂ |`\n3. Calculate `Dy = | a₁  c₁ | = (a₁c₂ - a₂c₁)`\n                  `| a₂  c₂ |`\n4. Solutions:\n   **x = Dx / D** and **y = Dy / D** (provided `D ≠ 0`).\n\n### Important Board Exam Tip:\nIf `D = 0` and `Dx = 0, Dy = 0`, the system has infinitely many solutions (coincident lines). If `D = 0` and `Dx ≠ 0` or `Dy ≠ 0`, the system has no solution (parallel lines).',
   true, true),

  ('notes', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a3333333-3333-3333-3333-333333333333', 'c3010000-0000-0000-0000-000000000001',
   'Comprehensive Notes: Gravitation',
   'Kepler''s Three Laws, Newton''s Law of Gravitation, value of g at different altitudes, free fall equations and escape velocity.',
   '# Chapter 1: Gravitation\n\n## 1. Kepler''s Laws of Planetary Motion\n- **First Law (Law of Orbits):** The orbit of a planet is an ellipse with the Sun at one of the foci.\n- **Second Law (Law of Areas):** The line joining the planet and the Sun sweeps equal areas in equal intervals of time.\n- **Third Law (Law of Periods):** The square of its period of revolution around the Sun is directly proportional to the cube of the mean distance of a planet from the Sun (`T² ∝ r³` or `T² / r³ = constant`).\n\n## 2. Newton''s Universal Law of Gravitation\nEvery object in the Universe attracts every other object with a definite force. This force is:\n1. Directly proportional to the product of their masses (`m₁m₂`).\n2. Inversely proportional to the square of the distance between them (`r²`).\n\nFormula:\n`F = G · (m₁ · m₂) / r²`\n\nWhere:\n- `G` is the Universal Gravitational Constant: **`6.673 × 10⁻¹¹ N·m²/kg²`**\n- S.I. unit of G: **`N·m²/kg²`**\n\n## 3. Acceleration Due to Gravity (g)\n`g = (G · M) / R²`\nOn the surface of the Earth: `g ≈ 9.8 m/s²` (maximum at poles ~9.832 m/s², minimum at equator ~9.78 m/s²).\n\n### Variation of g:\n1. **With altitude (height):** Decreases as height increases.\n2. **With depth:** Decreases as depth inside Earth increases, becoming zero at the center of the Earth.\n3. **Difference between Mass and Weight:**\n   - **Mass:** Amount of matter present in object. Scalar quantity, S.I. unit `kg`, constant everywhere.\n   - **Weight:** Force with which Earth attracts object (`W = m · g`). Vector quantity, S.I. unit `Newton (N)`, changes with location.',
   true, true);

-- Sample Resources: Short Notes (Quick Formula Sheets)
insert into public.resources (type, board_id, class_id, subject_id, chapter_id, title, description, content_text, is_published, allow_download)
values
  ('short_notes', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'c1010000-0000-0000-0000-000000000001',
   'Quick Revision & Formulas: Linear Equations',
   '1-page formula sheet: Standard form, Cramer''s determinants, conditions for consistency.',
   '### ⚡ Fast Revision Sheet: Linear Equations\n\n1. **Standard Form:** `ax + by + c = 0` (a, b ≠ 0)\n2. **Cramer''s Determinants:**\n   - `D = a₁b₂ - a₂b₁`\n   - `Dx = c₁b₂ - c₂b₁`\n   - `Dy = a₁c₂ - a₂c₁`\n   - `x = Dx / D`, `y = Dy / D`\n3. **Nature of Solutions:**\n   - `a₁/a₂ ≠ b₁/b₂` ➔ Unique Solution (Intersecting lines)\n   - `a₁/a₂ = b₁/b₂ = c₁/c₂` ➔ Infinitely many solutions (Coincident lines)\n   - `a₁/a₂ = b₁/b₂ ≠ c₁/c₂` ➔ No solution (Parallel lines)\n4. **Speed Tip for MCQ:** For equations like `ax + by = c` and `bx + ay = d`, first add both equations once, then subtract them once to easily find `x + y` and `x - y`!',
   true, true),

  ('short_notes', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'c1010000-0000-0000-0000-000000000002',
   'Quick Revision & Formulas: Quadratic Equations',
   'Discriminant conditions, roots formula, sum and product of roots.',
   '### ⚡ Fast Revision Sheet: Quadratic Equations\n\n1. **Standard Form:** `ax² + bx + c = 0` (`a ≠ 0`)\n2. **Quadratic Formula:** `x = (-b ± √(b² - 4ac)) / (2a)`\n3. **Discriminant (Δ):** `Δ = b² - 4ac`\n   - If `Δ > 0` ➔ Real and Unequal roots\n   - If `Δ = 0` ➔ Real and Equal roots (`x = -b / (2a)`)\n   - If `Δ < 0` ➔ Roots are not real (Imaginary)\n4. **Relation between roots (α, β) and coefficients:**\n   - Sum of roots: `α + β = -b / a`\n   - Product of roots: `α · β = c / a`\n   - To form equation: `x² - (α + β)x + (α · β) = 0`',
   true, true);

-- Sample Resources: Year-wise PYQ Papers (Page 7)
insert into public.resources (type, board_id, class_id, subject_id, title, description, year, is_published, allow_download)
values
  ('pyq', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'Mathematics Part 1 (Algebra) - March 2024 Question Paper', 'Official Maharashtra Board SSC March 2024 Examination Paper. Total Marks: 40. Time: 2 Hours.', 2024, true, true),
  ('pyq', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'Mathematics Part 1 (Algebra) - March 2023 Question Paper', 'Official SSC Board Question Paper with complete sections Q.1(A) to Q.5. Total Marks: 40.', 2023, true, true),
  ('pyq', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'Mathematics Part 1 (Algebra) - March 2022 Question Paper', 'Official Board Question Paper March 2022.', 2022, true, true),
  ('pyq', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a3333333-3333-3333-3333-333333333333', 'Science & Technology Part 1 - March 2024 Question Paper', 'Official SSC Board March 2024 Physics & Chemistry paper with MCQs, conceptual questions and numericals.', 2024, true, true),
  ('pyq', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a3333333-3333-3333-3333-333333333333', 'Science & Technology Part 1 - March 2023 Question Paper', 'Official SSC Board March 2023 Question paper.', 2023, true, true);

-- Sample Resources: Chapterwise PYQs (Page 8)
insert into public.resources (type, board_id, class_id, subject_id, chapter_id, title, description, content_text, year, marks, topic, is_published, allow_download)
values
  ('chapterwise_pyq', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'c1010000-0000-0000-0000-000000000001',
   'Find the value of determinant: | 4  3 | / | 2  7 |',
   'Board Exam question on determinant evaluation.',
   'Evaluate the determinant `| 4   3 |`\n                       `| 2   7 |`',
   2023, 1, 'Determinants', true, true),

  ('chapterwise_pyq', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'c1010000-0000-0000-0000-000000000001',
   'Solve the simultaneous equations using Cramer''s rule: 3x - 4y = 10, 4x + 3y = 5',
   'Frequent 3-mark board examination question.',
   'Solve by Cramer''s rule:\n`3x - 4y = 10`\n`4x + 3y = 5`\nShow all steps for D, Dx, Dy.',
   2024, 3, 'Cramer''s Rule', true, true),

  ('chapterwise_pyq', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a3333333-3333-3333-3333-333333333333', 'c3010000-0000-0000-0000-000000000001',
   'State Kepler''s three laws of planetary motion with a neat labeled diagram.',
   'Classic 3-mark question appearing consistently across 2020, 2022, 2024 board exams.',
   'State Kepler''s three laws of planetary motion. Draw an elliptical orbit diagram showing the sun at one focus and equal areas swept.',
   2024, 3, 'Kepler''s Laws', true, true);

-- Sample Resources: PYQ Solutions (Page 9)
insert into public.resources (type, board_id, class_id, subject_id, chapter_id, title, description, content_text, year, marks, topic, is_published, allow_download)
values
  ('pyq_solution', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'c1010000-0000-0000-0000-000000000001',
   'Solution: Solve 3x - 4y = 10 and 4x + 3y = 5 using Cramer''s Rule (March 2024)',
   'Detailed step-by-step working, determinant calculations and final answer.',
   '### Problem Statement:\nSolve by Cramer''s Rule:\n1) `3x - 4y = 10`\n2) `4x + 3y = 5`\n\n---\n\n### Step-by-Step Solution:\n\n**Step 1: Identify coefficients**\nHere:\n`a₁ = 3, b₁ = -4, c₁ = 10`\n`a₂ = 4, b₂ = 3,  c₂ = 5`\n\n**Step 2: Find Determinant D**\n`D = | 3  -4 | = (3 × 3) - (4 × -4) = 9 - (-16) = 9 + 16 = 25`\n`  | 4   3 |`\nSince `D ≠ 0`, a unique solution exists.\n\n**Step 3: Find Determinant Dx**\n`Dx = | 10  -4 | = (10 × 3) - (5 × -4) = 30 - (-20) = 30 + 20 = 50`\n`   |  5   3 |`\n\n**Step 4: Find Determinant Dy**\n`Dy = | 3  10 | = (3 × 5) - (4 × 10) = 15 - 40 = -25`\n`   | 4   5 |`\n\n**Step 5: Apply Cramer''s Rule**\n`x = Dx / D = 50 / 25 = 2`\n`y = Dy / D = -25 / 25 = -1`\n\n---\n\n### Final Answer:\n**`(x, y) = (2, -1)` is the solution of the given simultaneous equations.**',
   2024, 3, 'Cramer''s Rule', true, true),

  ('pyq_solution', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'a3333333-3333-3333-3333-333333333333', 'c3010000-0000-0000-0000-000000000001',
   'Solution: State Kepler''s three laws of planetary motion (March 2024)',
   'Board exam standard model answer with marks distribution rubric.',
   '### Model Answer (3 Marks):\n\n**1. Kepler''s First Law (Law of Orbits) [1 Mark]:**\nThe orbit of a planet is an ellipse with the Sun at one of the foci.\n\n**2. Kepler''s Second Law (Law of Areas) [1 Mark]:**\nThe straight line joining the planet and the Sun sweeps equal areas in equal intervals of time.\n*(If time taken from A to B is equal to time taken from C to D, then Area ASB = Area CSD)*.\n\n**3. Kepler''s Third Law (Law of Periods) [1 Mark]:**\nThe square of its period of revolution around the Sun is directly proportional to the cube of the mean distance of a planet from the Sun.\n- Mathematical expression: `T² ∝ r³`\n- Hence, `T² / r³ = Constant (K)`\n\nWhere:\n- `T` = Time period of revolution of the planet\n- `r` = Mean distance of the planet from the Sun.',
   2024, 3, 'Kepler''s Laws', true, true);
