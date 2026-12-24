-- ============================================================================
-- BoardsBuddy - Migration: Allow "Solve All Questions" in Quiz Mode (up to 1000)
-- Safe & idempotent: run once in Supabase Dashboard -> SQL Editor if your
-- selected chapter pool exceeds 50 published questions.
-- ============================================================================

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
