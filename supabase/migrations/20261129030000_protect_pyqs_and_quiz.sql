-- ============================================================================
-- BoardsBuddy Migration: Require Login for PYQ Papers & Interactive Quizzes
-- Restricts public anonymous reads strictly to Textbooks & Thumbnails,
-- and restricts quiz attempt RPCs to authenticated students.
-- ============================================================================

-- 1. Update public.resources SELECT RLS policy: only textbooks remain public
drop policy if exists "Public can view published textbooks and pyqs" on public.resources;
drop policy if exists "Public can view published textbooks" on public.resources;

create policy "Public can view published textbooks"
  on public.resources for select
  using (
    is_published = true
    and type = 'textbook'
  );

-- 2. Update Storage policy: pyqs/% now requires authenticated user (or admin)
drop policy if exists "Public read access for textbooks, pyqs and thumbnails" on storage.objects;
drop policy if exists "Public read access for textbooks and thumbnails" on storage.objects;

create policy "Public read access for textbooks and thumbnails"
  on storage.objects for select
  using (
    bucket_id = 'chapter-thumbnails'
    or (bucket_id = 'study-materials' and name like 'textbooks/%')
    or (bucket_id = 'study-materials' and auth.role() = 'authenticated')
    or public.is_admin()
  );

-- 3. Require authenticated student on start_quiz_attempt & revoke anon quiz execution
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

  if v_requested < 1 or v_requested > 50 then
    raise exception 'Question count must be between 1 and 50.';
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
    raise exception 'No published questions found for the selected chapter(s) and difficulty.';
  end if;

  if p_retry_question_ids is null and v_actual_count < v_requested then
    raise exception 'Only % published question(s) available for this selection.', v_actual_count;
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

revoke execute on function public.get_chapter_quiz_counts(uuid, text) from anon;
revoke execute on function public.get_published_quiz_count(uuid, uuid, uuid, uuid[], text) from anon;
revoke execute on function public.start_quiz_attempt(uuid, uuid, uuid, uuid[], integer, text, uuid[]) from anon;
revoke execute on function public.submit_quiz_attempt(uuid, jsonb, uuid) from anon;

grant execute on function public.get_chapter_quiz_counts(uuid, text) to authenticated;
grant execute on function public.get_published_quiz_count(uuid, uuid, uuid, uuid[], text) to authenticated;
grant execute on function public.start_quiz_attempt(uuid, uuid, uuid, uuid[], integer, text, uuid[]) to authenticated;
grant execute on function public.submit_quiz_attempt(uuid, jsonb, uuid) to authenticated;
