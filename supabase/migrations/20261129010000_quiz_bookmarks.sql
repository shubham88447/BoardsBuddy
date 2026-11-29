-- ============================================================================
-- BoardsBuddy - Migration: Quiz & Question Bookmarks
-- Date: 2026-11-29
-- Non-destructive migration for bookmarking quizzes and individual MCQs.
-- ============================================================================

create extension if not exists "uuid-ossp";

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
  on public.quiz_bookmarks for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Safely fetch bookmarked quiz configs & bookmarked questions (with answers only if previously attempted)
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
