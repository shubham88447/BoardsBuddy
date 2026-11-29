-- ============================================================================
-- BoardsBuddy - Migration: Google OAuth Profile Sync, Multi-Board Support & Quiz System
-- Date: 2026-11-29
-- Non-destructive migration: preserves all existing tables, data, and policies.
-- ============================================================================

create extension if not exists "uuid-ossp";

-- ============================================================================
-- 1. Profiles Updates (Google OAuth Sync & Dynamic Board/Class Preferences)
-- ============================================================================
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists selected_board_id uuid references public.boards(id) on delete set null;
alter table public.profiles add column if not exists selected_class_id uuid references public.classes(id) on delete set null;

-- Update handle_new_user trigger function to handle Google OAuth metadata safely
-- Never grants admin role on signup; always defaults to 'student'.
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

-- Allow authenticated users to insert/upsert their own profile row if missing
drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ============================================================================
-- 2. Quiz Tables
-- ============================================================================

-- A. Quiz Questions Bank (Admin-managed)
create table if not exists public.quiz_questions (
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

-- B. Quiz Attempts (Server-graded records)
create table if not exists public.quiz_attempts (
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

-- C. Quiz Responses (Per-question student selections & graded outcome)
create table if not exists public.quiz_responses (
  id uuid default uuid_generate_v4() primary key,
  attempt_id uuid references public.quiz_attempts(id) on delete cascade not null,
  question_id uuid references public.quiz_questions(id) on delete cascade not null,
  selected_option text check (selected_option in ('A', 'B', 'C', 'D') or selected_option is null),
  is_correct boolean not null default false,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique (attempt_id, question_id)
);

-- Indexes
create index if not exists idx_quiz_questions_lookup
  on public.quiz_questions(board_id, class_id, subject_id, chapter_id, status, difficulty);

create index if not exists idx_quiz_questions_chapter_status
  on public.quiz_questions(chapter_id, status);

create index if not exists idx_quiz_attempts_user
  on public.quiz_attempts(user_id, submitted_at desc);

create index if not exists idx_quiz_responses_attempt
  on public.quiz_responses(attempt_id);

-- ============================================================================
-- 3. Row Level Security (RLS) for Quiz Tables
-- ============================================================================
alter table public.quiz_questions enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.quiz_responses enable row level security;

-- quiz_questions: ONLY admins can read/write directly so answer keys (correct_option & explanation)
-- and unpublished draft questions are NEVER exposed to students before submission.
-- Students read sanitized published questions solely via SECURITY DEFINER RPC functions below.
drop policy if exists "Admin can view all quiz questions" on public.quiz_questions;
create policy "Admin can view all quiz questions"
  on public.quiz_questions for select
  using (public.is_admin());

drop policy if exists "Admin can insert quiz questions" on public.quiz_questions;
create policy "Admin can insert quiz questions"
  on public.quiz_questions for insert
  with check (public.is_admin());

drop policy if exists "Admin can update quiz questions" on public.quiz_questions;
create policy "Admin can update quiz questions"
  on public.quiz_questions for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin can delete quiz questions" on public.quiz_questions;
create policy "Admin can delete quiz questions"
  on public.quiz_questions for delete
  using (public.is_admin());

-- quiz_attempts: Students can only view their own submitted attempts; admins can view/delete all.
-- Direct INSERT/UPDATE from clients is intentionally disallowed so scores cannot be forged.
drop policy if exists "Users can view own quiz attempts" on public.quiz_attempts;
create policy "Users can view own quiz attempts"
  on public.quiz_attempts for select
  using ((auth.uid() is not null and auth.uid() = user_id) or public.is_admin());

drop policy if exists "Admin can delete quiz attempts" on public.quiz_attempts;
create policy "Admin can delete quiz attempts"
  on public.quiz_attempts for delete
  using (public.is_admin());

-- quiz_responses: Students can only read responses for their own submitted attempts; admins can read all.
drop policy if exists "Users can view own quiz responses" on public.quiz_responses;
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

-- ============================================================================
-- 4. Trusted Server-Side Quiz RPC Functions (SECURITY DEFINER)
-- ============================================================================

-- A. Get published question counts per chapter for a subject (no question text/answers exposed)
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

-- B. Get total published question count for selected chapters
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

-- C. Start a new quiz attempt (returns questions WITHOUT correct_option or explanation)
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
  if v_difficulty not in ('easy', 'medium', 'hard', 'mixed') then
    raise exception 'Invalid difficulty filter.';
  end if;

  if v_requested < 1 or v_requested > 50 then
    raise exception 'Question count must be between 1 and 50.';
  end if;

  -- Validate parent-child curriculum hierarchy & active status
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

-- D. Submit & grade quiz attempt completely server-side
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

  -- Build lookup map of question_id -> selected_option from client payload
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

  -- Grade strictly against authoritative quiz_questions records in attempt order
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
    -- Ephemeral guest attempts are not stored permanently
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

-- E. Review a previously submitted attempt (authenticated owner or admin only)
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

-- Grant RPC execution permissions
grant execute on function public.get_chapter_quiz_counts(uuid, text) to anon, authenticated;
grant execute on function public.get_published_quiz_count(uuid, uuid, uuid, uuid[], text) to anon, authenticated;
grant execute on function public.start_quiz_attempt(uuid, uuid, uuid, uuid[], integer, text, uuid[]) to anon, authenticated;
grant execute on function public.submit_quiz_attempt(uuid, jsonb, uuid) to anon, authenticated;
grant execute on function public.get_quiz_attempt_review(uuid) to authenticated;
